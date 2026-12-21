// SPDX-License-Identifier: Apache-2.0
// Write the third-party notices of a desktop host build: every package the
// executable links for a target, with its license expression and the license
// files it publishes, each distinct text once. The V8 crate publishes no
// license file for itself, for V8 or for the libraries its static library is
// built from; the repository keeps their texts, verbatim and for one version
// of the crate, in third-party/rusty-v8-<version>.NOTICES. A package that
// publishes no license file but offers Apache-2.0 is given the Apache-2.0 text
// of this repository's LICENSE, and one that offers MIT the MIT text with its
// authors. Anything still missing is named on the Status line, and the result
// reports itself incomplete. --check-v8-library reads the symbols of a V8
// static library and refuses one that holds a project the notices leave out.
import {spawn, spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {createReadStream, createWriteStream, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync,
  writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createInterface} from 'node:readline';
import {pipeline} from 'node:stream/promises';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {createGunzip} from 'node:zlib';

/** The MIT License, without its copyright line. */
export const MIT_TEXT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

/** Whether a license expression offers `id` alone, as one of its choices. */
export function offers(expression, id) {
  if (!expression || /\b(AND|WITH)\b/.test(expression)) return false;
  return expression.split(/\s+OR\s+|\s*\/\s*/).map(part => part.replace(/[()]/g, '').trim()).includes(id);
}

/** File names a package's license texts go by. */
export const LICENSE_FILE = /^(licen[cs]e|copying|notice|unlicense|copyright)/i;

/**
 * The license texts of the V8 static library that the repository keeps: the
 * version of the v8 crate they belong to, the V8 it builds and the file that
 * holds them, relative to the repository root.
 */
export const V8_NOTICES = Object.freeze({crate: '158.1.0', v8: '15.8.62.23', file: 'third-party/rusty-v8-158.1.0.NOTICES'});

// A C++ namespace as nm writes it once demangled, or as an MSVC name keeps it when it is not.
const ns = (...names) => new RegExp(`\\b${names.join('::')}::|@${[...names].reverse().join('@')}@`);

/**
 * What the static library of the v8 crate holds besides the crate's own code,
 * read from its symbols and from the V8 and rusty_v8 sources of
 * V8_NOTICES.crate. Each project is given with the license it is used under;
 * `symbols` matches names that only its code defines, where it has such names.
 * Some projects are linked on some targets only: libc++abi and libunwind are
 * not used by every target, nor valgrind.h outside x64. Header-only code,
 * such as FP16 and Valgrind's, leaves no name of its own; TimSort is counted
 * by the builtin that the snapshot generator made from it.
 */
export const V8_COMPONENTS = Object.freeze([
  {name: 'V8, with its fdlibm and Strongtalk assembler code', license: 'BSD-3-Clause'},
  {name: 'TimSort of Array.prototype.sort, ported from CPython', license: 'PSF-2.0',
    symbols: /^_?Builtins_ArrayPrototypeSort$/},
  {name: 'inspector_protocol', license: 'BSD-3-Clause', symbols: ns('v8_crdtp')},
  {name: 'rapidhash', license: 'BSD-2-Clause', symbols: /rapidhash/},
  {name: 'HalfSipHash', license: 'CC0-1.0', symbols: /\bhalfsiphash\b/},
  {name: 'UTF-8 decoder of Bjoern Hoehrmann', license: 'MIT', symbols: /Utf8DfaDecoder/},
  {name: 'Valgrind client header', license: 'the BSD-style license of valgrind.h'},
  {name: 'ICU 78', license: 'Unicode-3.0, with the notices its LICENSE file collects', symbols: ns('icu_\\d+')},
  {name: 'Abseil', license: 'Apache-2.0', symbols: ns('absl')},
  {name: 'libc++', license: 'Apache-2.0 WITH LLVM-exception', symbols: ns('std', '__Cr')},
  {name: 'libc++abi', license: 'Apache-2.0 WITH LLVM-exception', symbols: /\b__cxxabiv1::|^_{2,3}cxa_\w+$/},
  {name: 'libunwind', license: 'Apache-2.0 WITH LLVM-exception',
    symbols: /\blibunwind::|^_{1,2}Unwind_[A-Za-z]+$|^_?unw_[a-z_]+$/},
  {name: 'LLVM libc', license: 'Apache-2.0 WITH LLVM-exception', symbols: /__llvm_libc/},
  {name: 'Highway', license: 'Apache-2.0 OR BSD-3-Clause', symbols: ns('hwy')},
  {name: 'simdutf', license: 'MIT', symbols: ns('simdutf')},
  {name: 'fast_float', license: 'BSL-1.0, one of Apache-2.0 OR BSL-1.0 OR MIT', symbols: ns('fast_float')},
  {name: 'Dragonbox', license: 'BSL-1.0, one of Apache-2.0 WITH LLVM-exception OR BSL-1.0',
    symbols: ns('jkj', 'dragonbox')},
  {name: 'FP16', license: 'MIT'}
]);

/**
 * Projects of the V8 and rusty_v8 source trees that the static library does
 * not link, so their texts are not in the notices: a library that holds any
 * of them is refused by --check-v8-library.
 */
export const V8_UNLISTED = Object.freeze([
  {name: 'PartitionAlloc', symbols: ns('partition_alloc')},
  {name: 'zlib', symbols: /\bCr_z_\w|^_{0,2}(deflate|inflate)(Init2?_|End|Reset)$/},
  {name: 're2', symbols: ns('re2')},
  {name: 'jsoncpp', symbols: /(^|[^\w])Json::|@Json@/},
  {name: 'fadec', symbols: /\bfd_(decode|format)/},
  {name: 'disarm', symbols: /\bda64_\w/},
  {name: 'the Wasm C API', symbols: /\bwasm_(engine|store|module|instance)_new\b/},
  {name: 'VTune', symbols: /\bvTune::|@vTune@|\biJIT_\w/},
  {name: 'googletest', symbols: /\btesting::(internal|Test|AssertionResult)\b|@testing@@/}
]);

/**
 * How many of a static library's defined symbols each project accounts for,
 * and which unlisted projects it holds. `symbols` are names as nm gives them.
 */
export function v8LibraryReport(symbols) {
  const count = pattern => symbols.reduce((total, name) => total + (pattern.test(name) ? 1 : 0), 0);
  const listed = Object.fromEntries(V8_COMPONENTS.filter(item => item.symbols).map(item => [item.name, count(item.symbols)]));
  const unlisted = Object.fromEntries(V8_UNLISTED.map(item => [item.name, count(item.symbols)]));
  return {symbols: symbols.length, listed, unlisted, extra: Object.keys(unlisted).filter(name => unlisted[name] > 0)};
}

/**
 * The packages the executable links: those reached from the root through
 * normal dependencies, without build-only or development-only ones and
 * without the first-party packages of this repository, sorted by name and
 * version.
 */
export function linkedPackages(metadata) {
  const packages = new Map(metadata.packages.map(item => [item.id, item]));
  const nodes = new Map(metadata.resolve.nodes.map(node => [node.id, node]));
  const root = metadata.resolve.root;
  const seen = new Set();
  const stack = [root];
  while (stack.length) {
    const id = stack.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    for (const dep of nodes.get(id)?.deps ?? [])
      if (dep.dep_kinds.some(kind => kind.kind === null)) stack.push(dep.pkg);
  }
  seen.delete(root);
  return [...seen].map(id => packages.get(id)).filter(item => item.source !== null)
    .sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version, undefined, {numeric: true}));
}

/** A package's license files, by name, with their bytes. */
export function licenseFiles(item, read = readFileSync, list = readdirSync) {
  const dir = path.dirname(item.manifest_path);
  const names = new Set(list(dir).filter(name => LICENSE_FILE.test(name)));
  if (item.license_file) names.add(item.license_file);
  return [...names].sort().flatMap(name => {
    try {
      if (!statSync(path.join(dir, name)).isFile()) return [];
      return [{name, text: read(path.join(dir, name), 'utf8')}];
    } catch {
      return [];
    }
  });
}

/**
 * The notices as text, and whether they are complete: every package is
 * listed with its expression and its files, each distinct text printed once
 * and cited by number. A package without files is given the Apache-2.0 text
 * (`apacheText`) when it offers Apache-2.0 and the MIT text when it offers
 * MIT. `v8Notices` is {crate, v8, text}: the kept texts of the V8 static
 * library, which serve only the version of the v8 crate they were kept for.
 * The Status line says what is still missing. A text keeps its lines as they
 * are; only line ends, a byte order mark and blank lines around it change.
 */
export function renderNotices({target, packages, filesOf = licenseFiles, v8Notices = null, apacheText = null}) {
  const texts = new Map();
  const cite = text => {
    const clean = text.replace(/\r\n/g, '\n').replace(/^\uFEFF/, '').replace(/^(?:[ \t]*\n)+/, '').trimEnd();
    const key = createHash('sha256').update(clean).digest('hex');
    if (!texts.has(key)) texts.set(key, {number: texts.size + 1, text: clean});
    return texts.get(key).number;
  };
  const v8 = packages.find(item => item.name === 'v8');
  const v8Texts = v8 && v8Notices && v8Notices.crate === v8.version ? v8Notices : null;
  const body = [];
  const bare = [];
  for (const item of packages) {
    body.push(`${item.name} ${item.version}`, `  License: ${item.license ?? item.license_file ?? 'not declared'}`);
    if (item.repository) body.push(`  Repository: ${item.repository}`);
    const files = filesOf(item);
    const authors = item.authors?.length ? item.authors.join(', ') : `the ${item.name} authors`;
    if (files.length) for (const file of files) body.push(`  ${file.name}: text ${cite(file.text)}`);
    else if (item === v8 && v8Texts)
      body.push(`  The package publishes no license file. Its LICENSE is the rusty_v8 record of text ${cite(v8Texts.text)}`);
    else if (apacheText && offers(item.license, 'Apache-2.0'))
      body.push(`  The package publishes no license file. It is used under Apache-2.0: text ${cite(apacheText)}`);
    else if (offers(item.license, 'MIT'))
      body.push('  The package publishes no license file. It is used under MIT:',
        `  Copyright (c) ${authors}`, `  text ${cite(MIT_TEXT)}`);
    else {
      bare.push(item.name);
      body.push('  The package publishes no license file.');
      if (item.authors?.length) body.push(`  Authors: ${item.authors.join(', ')}`);
    }
    body.push('');
  }
  if (v8) {
    body.push('V8 static library');
    if (v8Texts) {
      body.push(`  The v8 package links a static library that holds V8 ${v8Texts.v8} and code from these projects, some on some`,
        '  targets only:');
      for (const component of V8_COMPONENTS) body.push(`  - ${component.name}: ${component.license}`);
      body.push(`  Their license texts, each as it came after the address it was copied from: text ${cite(v8Texts.text)}`);
    } else if (v8Notices) {
      body.push(`  The repository keeps the license texts of the static library of v8 ${v8Notices.crate}, not of ${v8.version}.`);
    } else body.push('  Their license texts are not included.');
    body.push('');
  }
  const missing = [
    ...(v8 && !v8Texts ? [`the license texts of the projects in the static library of v8 ${v8.version}`] : []),
    ...(bare.length ? [`license texts for ${[...new Set(bare)].join(', ')}`] : [])
  ];
  const lines = [
    'Third-party notices for the Egret desktop host',
    '',
    `Target: ${target}`,
    `Status: ${missing.length ? 'incomplete: missing ' + missing.join('; ') : 'complete'}`,
    'The host is Apache-2.0. It links the packages below; each is listed with the license it is offered under and the',
    'license files it publishes. A text shared by several packages is printed once, under "Texts", and cited by number.',
    '',
    ...body,
    'Texts',
    ''
  ];
  for (const {number, text} of texts.values()) lines.push(`--- text ${number} ---`, text, '');
  return {text: lines.join('\n'), complete: missing.length === 0, missing, packages: packages.length, texts: texts.size};
}

/** The kept V8 texts under `root`, or null when the file is not there. */
export function readV8Notices(root) {
  const file = path.join(root, V8_NOTICES.file);
  return existsSync(file) ? {...V8_NOTICES, text: readFileSync(file, 'utf8')} : null;
}

/** The target triple the local Rust compiler builds for. */
function hostTriple() {
  const result = spawnSync('rustc', ['-vV'], {encoding: 'utf8'});
  const triple = /^host: (\S+)$/m.exec(result.stdout ?? '')?.[1];
  if (!triple) throw Error('rustc -vV did not name the host target');
  return triple;
}

/** The defined symbols of a static library, read with llvm-nm or nm; a .gz file is unpacked first. */
async function librarySymbols(file) {
  const tool = ['llvm-nm', 'nm'].find(name => spawnSync(name, ['--version'], {stdio: 'ignore'}).status === 0);
  if (!tool) throw Error('Neither llvm-nm nor nm is on the PATH');
  let library = file;
  let temp = null;
  if (file.endsWith('.gz')) {
    temp = mkdtempSync(path.join(os.tmpdir(), 'egret-v8-library-'));
    library = path.join(temp, path.basename(file, '.gz'));
    await pipeline(createReadStream(file), createGunzip(), createWriteStream(library));
  }
  try {
    const child = spawn(tool, ['-C', '--defined-only', library], {stdio: ['ignore', 'pipe', 'inherit']});
    const closed = once(child, 'close');
    const names = [];
    for await (const line of createInterface({input: child.stdout, crlfDelay: Infinity})) {
      const match = /^[0-9a-fA-F]+ [A-Za-z?-] (.+)$/.exec(line);
      if (match) names.push(match[1]);
    }
    const [status] = await closed;
    if (status !== 0) throw Error(`${tool} exited with ${status}`);
    return {tool, names};
  } finally {
    if (temp) rmSync(temp, {recursive: true, force: true});
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const {values} = parseArgs({options: {
    'host-dir': {type: 'string'}, target: {type: 'string'}, out: {type: 'string'}, offline: {type: 'boolean', default: false},
    'check-v8-library': {type: 'string'}
  }});
  if (values['check-v8-library']) {
    const {tool, names} = await librarySymbols(values['check-v8-library']);
    const report = v8LibraryReport(names);
    console.log(JSON.stringify({library: path.basename(values['check-v8-library']), tool, crate: V8_NOTICES.crate, ...report}));
    if (!report.symbols) throw Error(`${tool} gave no defined symbols`);
    if (report.extra.length)
      throw Error(`The V8 static library holds ${report.extra.join(', ')}, whose license texts the notices leave out`);
  } else {
    if (!values.out) throw Error('Supply --out <file> [--target <triple>] [--host-dir <dir>] [--offline], or --check-v8-library <file>');
    const hostDir = path.resolve(values['host-dir'] ?? fileURLToPath(new URL('./host', import.meta.url)));
    const target = values.target ?? hostTriple();
    const args = ['metadata', '--format-version', '1', '--locked', '--filter-platform', target, ...(values.offline ? ['--offline'] : [])];
    const result = spawnSync('cargo', args, {cwd: hostDir, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024});
    if (result.status !== 0) throw Error(`cargo metadata failed: ${(result.stderr ?? '').slice(-400)}`);
    const root = fileURLToPath(new URL('../../', import.meta.url));
    const apacheText = readFileSync(path.join(root, 'LICENSE'), 'utf8');
    if (!/^\s*Apache License\s+Version 2\.0,/.test(apacheText)) throw Error("The repository's LICENSE is not the Apache-2.0 text");
    const notices = renderNotices({target, packages: linkedPackages(JSON.parse(result.stdout)), apacheText,
      v8Notices: readV8Notices(root)});
    writeFileSync(values.out, notices.text.endsWith('\n') ? notices.text : notices.text + '\n');
    console.log(JSON.stringify({target, packages: notices.packages, texts: notices.texts, complete: notices.complete,
      missing: notices.missing}));
  }
}
