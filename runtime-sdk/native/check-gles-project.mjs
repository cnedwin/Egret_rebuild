// SPDX-License-Identifier: Apache-2.0
// Draws the shared 2D pixel corpora, the ones of the Metal and wgpu checks, with the GLES renderer of the Android and
// HarmonyOS players.
//
//   node runtime-sdk/native/check-gles-project.mjs --corpus <file>
//     Writes all cases into one file, for `check/gles-corpus.c` in an application on a phone.
//   node runtime-sdk/native/check-gles-project.mjs --archive <libegret_runtime_native.a> --gles <directory> --headers <directory>
//     Builds the check program for this computer and runs it. The archive is made with `cargo build --release --features
//     gles-host-tests`; `--gles` has libGLESv2 and libEGL, those of ANGLE for example, and `--headers` the EGL, GLES3 and
//     KHR headers of Khronos.
import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {writeFixtures} from '../ios/check-metal-project.mjs';
import {writeMaskFixtures} from '../ios/mask-metal-fixtures.mjs';
import {writeAffineClipFixtures} from '../scene/project-affine-clip-fixtures.mjs';
import {writeShaderFixtures} from '../scene/project-shader-fixtures.mjs';
import {writeSpineTintFixtures} from '../scene/project-spine-tint-fixtures.mjs';

const {values} = parseArgs({options:Object.fromEntries(['corpus', 'archive', 'gles', 'headers'].map(name => [name, {type:'string'}]))});
if (!values.corpus && !(values.archive && values.gles && values.headers)) throw new Error('--corpus <file>, or --archive, --gles and --headers');
const here = dirname(fileURLToPath(import.meta.url)), dir = mkdtempSync(join(tmpdir(), 'egret-gles-project-'));

/** The cases of all manifests in one shape: a frame, its pages and programs, and the colours at some of its pixels. */
async function collect() {
  const cases = [], read = (from, name) => readFileSync(join(from, name));
  const manifest = (from, name) => JSON.parse(readFileSync(join(from, name), 'utf8'));
  const add = (from, prefix, test, {size, pages = [], expected = [], programs = []}) => {
    cases.push({name:prefix + test.name, size, packet:read(from, test.name + '.bin'), expected, programs,
      pages:pages.map(page => ({slot:page.slot, width:page.w ?? page.width, height:page.h ?? page.height, pixels:read(from, page.file)}))});
  };
  await writeFixtures(dir);
  for (const test of manifest(dir, 'cases.json')) add(dir, 'project/', test, {size:[test.width, test.height], pages:test.pages, expected:test.probes});
  await writeMaskFixtures(dir);
  for (const test of manifest(dir, 'effect-masks.json')) {
    if (!test.world) add(dir, 'mask/', test, {size:[test.width, test.height], expected:test.probes, pages:[{slot:1, w:test.pageWidth, h:test.pageHeight, file:test.file}]});
  }
  const more = [['clip/', writeAffineClipFixtures, 'project-affine-clips.json'], ['tint/', writeSpineTintFixtures, 'project-spine-tint.json'], ['shader/', writeShaderFixtures, 'project-shaders.json']];
  for (const [prefix, write, name] of more) {
    const own = join(dir, prefix);
    mkdirSync(own);
    await write(own);
    for (const test of manifest(own, name).cases) {
      // The world of the shaders is its background alone, which needs no meshes before it.
      if (!test.world || test.programs) add(own, prefix, test, {size:test.physical, pages:test.pages, expected:test.expected, programs:test.programs?.glsl});
    }
  }
  return cases;
}

function pack(cases) {
  const parts = [], word = value => parts.push(Buffer.from(Int32Array.of(value).buffer)), bytes = data => { word(data.length); parts.push(Buffer.from(data)); };
  word(cases.length);
  for (const {name, size, pages, programs, packet, expected = []} of cases) {
    bytes(Buffer.from(name));
    for (const value of [...size, pages.length]) word(value);
    for (const {slot, width, height, pixels} of pages) {
      for (const value of [slot, width, height]) word(value);
      bytes(pixels);
    }
    word(programs.length);
    for (const {number, text} of programs) {
      word(number);
      bytes(Buffer.from(text));
    }
    bytes(packet);
    word(expected.length);
    for (const probe of expected) for (const value of probe) word(value);
  }
  // The last program is one that no driver takes, and the line of the author's function that it has to name.
  const said = JSON.parse(cases.find(({programs}) => programs.length > 0).programs[0].text), line = said.fragment.split('\n').length + 2;
  bytes(Buffer.from(JSON.stringify({...said, fragment:said.fragment + '\n\nfloat broken() { return missing; }'})));
  word(line);
  return Buffer.concat(parts);
}

try {
  const corpus = values.corpus ? resolve(values.corpus) : join(dir, 'corpus.bin');
  writeFileSync(corpus, pack(await collect()));
  if (values.archive) {
    const program = join(dir, 'gles-corpus'), libraries = resolve(values.gles);
    execFileSync('cc', ['-O1', '-Wall', '-I', resolve(values.headers), '-I', join(here, 'include'), join(here, 'check/gles-corpus.c'), resolve(values.archive),
      '-L', libraries, '-lGLESv2', '-lEGL', '-o', program], {stdio:'inherit'});
    // The libraries of a browser name each other by the directory that they are started in.
    // Pages are read in another way where a phone lacks an extension, and the second run does without it.
    for (const missing of ['', 'GL_EXT_texture_sRGB_decode']) {
      console.log(missing ? `Without ${missing}` : 'With every extension of this computer');
      execFileSync(program, [corpus], {stdio:'inherit', cwd:libraries, env:{...process.env, EGRET_GLES_WITHOUT:missing}});
    }
  }
} finally {
  rmSync(dir, {recursive:true, force:true});
}
