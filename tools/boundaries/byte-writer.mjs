// SPDX-License-Identifier: Apache-2.0
// The byte writer (BW1).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { root } from './common.mjs';
import { forbidden, projectFacade } from './packages.mjs';
import { facade, runtimeFacade } from './rendering.mjs';
import { textEntries } from './text.mjs';
import { byteReaderModuleReference, byteReaderStrip } from './byte-reader.mjs';
import { assetGroupSourceEntries } from './asset-group.mjs';
import { mouseFacade } from './mouse-input.mjs';
// BW1_BOUNDARY_BEGIN
// BW1 runs after all retained policies. The original BR1 clauses and refusal
// precedence stay intact; only the two root value inventories grow above.
const byteWriterValues = ['BYTE_WRITER_LIMITS', 'ByteWriter'];
const byteWriterModuleReference = /["'][^"']*(?:^|\/)ByteWriter\.js["']/;
const byteWriterEntries = [
  ...textEntries,
  ['project', projectFacade, 'packages/project/dist/index'],
  ['web/input', mouseFacade, 'packages/engine/dist/web/input']
];
const byteWriterSourceEntries = { ...assetGroupSourceEntries, 'web/input': 'packages/engine/web/input.ts' };
const byteWriterModule = await import(new URL('../../packages/runtime/dist/ByteWriter.js', import.meta.url));
if (JSON.stringify(Object.keys(byteWriterModule)) !== JSON.stringify(byteWriterValues))
  throw new Error('runtime: canonical ByteWriter runtime export surface mismatch');
for (const name of byteWriterValues) {
  if (runtimeFacade[name] !== byteWriterModule[name])
    throw new Error('runtime: ByteWriter module identity mismatch: ' + name);
  if (facade[name] !== runtimeFacade[name]) throw new Error('root: ByteWriter runtime identity mismatch: ' + name);
}
if (
  typeof byteWriterModule.ByteWriter !== 'function' ||
  typeof byteWriterModule.BYTE_WRITER_LIMITS !== 'object' ||
  byteWriterModule.BYTE_WRITER_LIMITS === null ||
  !Object.isFrozen(byteWriterModule.BYTE_WRITER_LIMITS) ||
  JSON.stringify(Object.keys(byteWriterModule.BYTE_WRITER_LIMITS)) !== JSON.stringify(['maxBytes']) ||
  byteWriterModule.BYTE_WRITER_LIMITS.maxBytes !== 16777216
)
  throw new Error('runtime: canonical ByteWriter limits/value surface mismatch');
for (const [entry, values, stem] of byteWriterEntries) {
  const sourceFile = byteWriterSourceEntries[entry];
  const checkedFiles = [sourceFile, stem + '.js', stem + '.d.ts'];
  if (entry !== 'root' && entry !== 'runtime') {
    const code = checkedFiles.map(file => byteReaderStrip(readFileSync(path.join(root, file), 'utf8'))).join('\n');
    for (const name of byteWriterValues)
      if (name in values || new RegExp('\\b' + name + '\\b').test(code))
        throw new Error(entry + ': root/runtime-only ByteWriter port leaked: ' + name);
    if (byteWriterModuleReference.test(code)) throw new Error(entry + ': root/runtime-only ByteWriter module leaked');
    continue;
  }
  if (
    typeof values.ByteWriter !== 'function' ||
    typeof values.BYTE_WRITER_LIMITS !== 'object' ||
    values.BYTE_WRITER_LIMITS === null
  )
    throw new Error(entry + ': ByteWriter value surface missing');
  const target = entry === 'root' ? '@egret/runtime' : './ByteWriter.js';
  for (const file of checkedFiles) {
    const code = byteReaderStrip(readFileSync(path.join(root, file), 'utf8'));
    const ports = [...code.matchAll(/export(\s+type)?\s*\{([^}]+)\}\s*from\s*["']([^"']+)["'];?/g)].filter(
      match =>
        byteWriterValues.some(name => new RegExp('\\b' + name + '\\b').test(match[2])) ||
        /(?:^|\/)ByteWriter\.js$/.test(match[3])
    );
    const remainder = ports.reduce((text, match) => text.replace(match[0], ''), code);
    // Each root has one original named value forward, in source and emissions.
    // An erased alias, split clause or unrelated target is not that forward.
    if (
      ports.length !== 1 ||
      ports[0][1] ||
      ports[0][3] !== target ||
      JSON.stringify(
        ports[0][2]
          .split(',')
          .map(name => name.trim())
          .sort()
      ) !== JSON.stringify(byteWriterValues) ||
      byteWriterValues.some(name => new RegExp('\\b' + name + '\\b').test(remainder)) ||
      byteWriterModuleReference.test(remainder)
    )
      throw new Error(entry + ': exact ByteWriter value re-export mismatch: ' + file);
  }
}
// ByteOrder remains the original BR1 erased type. This leaf imports it once
// from ByteReader; it neither declares nor forwards a second public order type.
for (const file of ['packages/runtime/src/ByteWriter.ts', 'packages/runtime/dist/ByteWriter.d.ts']) {
  const code = byteReaderStrip(readFileSync(path.join(root, file), 'utf8'));
  const names = [...code.matchAll(/\bexport\s+(?:declare\s+)?(?:type|interface|function|const|class|enum)\s+(\w+)/g)]
    .map(match => match[1])
    .sort();
  const exportCount = (code.replace(/^[ \t]*export[ \t]*\{[ \t]*\}[ \t]*;[ \t]*\r?$/gm, '').match(/\bexport\b/g) ?? [])
    .length;
  if (JSON.stringify(names) !== JSON.stringify(byteWriterValues) || exportCount !== 2)
    throw new Error('runtime: canonical ByteWriter declaration/source export surface mismatch: ' + file);
  const orderPorts = [...code.matchAll(/\bimport(\s+type)?\s*\{([^}]+)\}\s*from\s*["']([^"']+)["'];?/g)].filter(
    match => /\bByteOrder\b/.test(match[2]) || /(?:^|\/)ByteReader\.js$/.test(match[3])
  );
  const remainder = orderPorts.reduce((text, match) => text.replace(match[0], ''), code);
  if (
    orderPorts.length !== 1 ||
    !orderPorts[0][1] ||
    orderPorts[0][2].trim() !== 'ByteOrder' ||
    orderPorts[0][3] !== './ByteReader.js' ||
    byteReaderModuleReference.test(remainder) ||
    /\b(?:type|interface|class|enum|const|function)\s+ByteOrder\b/.test(remainder)
  )
    throw new Error('runtime: canonical ByteWriter original ByteOrder type import mismatch: ' + file);
}
const byteWriterEmitted = byteReaderStrip(readFileSync(path.join(root, 'packages/runtime/dist/ByteWriter.js'), 'utf8'));
if (/\bByteOrder\b/.test(byteWriterEmitted) || byteReaderModuleReference.test(byteWriterEmitted))
  throw new Error('runtime: ByteWriter ByteOrder import must be erased');
// A declaration or triple-slash dependency must not acquire a host ambient.
// Keep the earlier generic/BR1 refusals authoritative when they already apply.
for (const file of [
  'packages/runtime/src/ByteWriter.ts',
  'packages/runtime/dist/ByteWriter.js',
  'packages/runtime/dist/ByteWriter.d.ts'
]) {
  const raw = readFileSync(path.join(root, file), 'utf8'),
    code = byteReaderStrip(raw);
  if (
    forbidden.test(code) ||
    /\b(?:HTMLElement|Document|Window|Navigator|NodeJS)\b/.test(code) ||
    /\/\/\/\s*<reference\s+(?:lib\s*=\s*["']dom(?:\.iterable)?["']|types\s*=\s*["']node["'])/i.test(raw)
  )
    throw new Error(file + ': host ambient dependency');
}
// BW1_BOUNDARY_END
