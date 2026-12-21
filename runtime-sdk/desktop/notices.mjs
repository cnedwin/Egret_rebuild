// SPDX-License-Identifier: Apache-2.0
// Write the third-party notices of a desktop host build: every package the
// executable links for a target, with its license expression and the license
// files it publishes, each distinct text once. The V8 crate publishes no
// license file for V8 or for the libraries its static library is built
// from; their texts come from --v8-notices. A package that publishes no
// license file but offers Apache-2.0 is given the Apache-2.0 text of this
// repository's LICENSE, and one that offers MIT the MIT text with its
// authors. Anything still missing is named on the Status line, and the
// result reports itself incomplete.
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readdirSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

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
 * What the V8 static library is built from, besides V8 itself, as the
 * crate's third_party directory names it; build tools and test frameworks
 * that are not linked are left out.
 */
export const V8_COMPONENTS = Object.freeze([
  {name: 'V8', license: 'BSD-3-Clause'},
  {name: 'ICU', license: 'Unicode-3.0'},
  {name: 'Abseil', license: 'Apache-2.0'},
  {name: 'libc++, libc++abi and libunwind', license: 'Apache-2.0 WITH LLVM-exception'},
  {name: 'LLVM libc', license: 'Apache-2.0 WITH LLVM-exception'},
  {name: 'Highway', license: 'Apache-2.0 OR BSD-3-Clause'},
  {name: 'simdutf', license: 'Apache-2.0 OR MIT'},
  {name: 'fast_float', license: 'Apache-2.0 OR BSL-1.0 OR MIT'},
  {name: 'Dragonbox', license: 'Apache-2.0 WITH LLVM-exception OR BSL-1.0'},
  {name: 'FP16', license: 'MIT'},
  {name: 'PartitionAlloc', license: 'BSD-3-Clause'}
]);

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
 * MIT; V8's libraries take their texts from `v8Notices`. The Status line
 * says what is still missing.
 */
export function renderNotices({target, packages, filesOf = licenseFiles, v8Notices = null, apacheText = null}) {
  const texts = new Map();
  const cite = text => {
    const clean = text.replace(/\r\n/g, '\n').trim();
    const key = createHash('sha256').update(clean).digest('hex');
    if (!texts.has(key)) texts.set(key, {number: texts.size + 1, text: clean});
    return texts.get(key).number;
  };
  const body = [];
  const bare = [];
  for (const item of packages) {
    body.push(`${item.name} ${item.version}`, `  License: ${item.license ?? item.license_file ?? 'not declared'}`);
    if (item.repository) body.push(`  Repository: ${item.repository}`);
    const files = filesOf(item);
    const authors = item.authors?.length ? item.authors.join(', ') : `the ${item.name} authors`;
    if (files.length) for (const file of files) body.push(`  ${file.name}: text ${cite(file.text)}`);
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
  const v8 = packages.some(item => item.name === 'v8');
  if (v8) {
    body.push('V8 static library', '  The v8 package links a static library built from these projects:');
    for (const component of V8_COMPONENTS) body.push(`  - ${component.name}: ${component.license}`);
    body.push(v8Notices ? `  Their license texts: text ${cite(v8Notices)}` : '  Their license texts are not included.');
    body.push('');
  }
  const missing = [
    ...(v8 && !v8Notices ? ["the license texts of the projects in V8's static library"] : []),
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

/** The target triple the local Rust compiler builds for. */
function hostTriple() {
  const result = spawnSync('rustc', ['-vV'], {encoding: 'utf8'});
  const triple = /^host: (\S+)$/m.exec(result.stdout ?? '')?.[1];
  if (!triple) throw Error('rustc -vV did not name the host target');
  return triple;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const {values} = parseArgs({options: {
    'host-dir': {type: 'string'}, target: {type: 'string'}, out: {type: 'string'}, offline: {type: 'boolean', default: false},
    'v8-notices': {type: 'string'}
  }});
  if (!values.out) throw Error('Supply --out <file> [--target <triple>] [--host-dir <dir>] [--v8-notices <file>] [--offline]');
  const hostDir = path.resolve(values['host-dir'] ?? fileURLToPath(new URL('./host', import.meta.url)));
  const target = values.target ?? hostTriple();
  const args = ['metadata', '--format-version', '1', '--locked', '--filter-platform', target, ...(values.offline ? ['--offline'] : [])];
  const result = spawnSync('cargo', args, {cwd: hostDir, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024});
  if (result.status !== 0) throw Error(`cargo metadata failed: ${(result.stderr ?? '').slice(-400)}`);
  const apacheText = readFileSync(new URL('../../LICENSE', import.meta.url), 'utf8');
  if (!/^\s*Apache License\s+Version 2\.0,/.test(apacheText)) throw Error("The repository's LICENSE is not the Apache-2.0 text");
  const notices = renderNotices({target, packages: linkedPackages(JSON.parse(result.stdout)), apacheText,
    v8Notices: values['v8-notices'] ? readFileSync(values['v8-notices'], 'utf8') : null});
  writeFileSync(values.out, notices.text.endsWith('\n') ? notices.text : notices.text + '\n');
  console.log(JSON.stringify({target, packages: notices.packages, texts: notices.texts, complete: notices.complete,
    missing: notices.missing}));
}
