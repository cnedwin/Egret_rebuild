// SPDX-License-Identifier: Apache-2.0
// How Egret Migrate brings the shaders of a classic game over: finding them in the sources, watching them run, writing
// them into the new project, saying what is left to do, and holding both sides against each other. No browser is used
// here: the page functions run against stand-ins, and the pictures that are judged are made up.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire, stripTypeScriptTypes } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { createClassicFilters, engineShaders } from '../../tools/egret-migrate/compat/filters.mjs';
import { encodePng } from '../../tools/egret-migrate/rewrite/png.mjs';
import { explain } from '../../tools/egret-migrate/rewrite/review.mjs';
import { shaderLines } from '../../tools/egret-migrate/rewrite/review-report.mjs';
import { compareShaders, engineOf, gatherLooks } from '../../tools/egret-migrate/shaders/bench.mjs';
import { keepWorn, openNewShader, wornShaders } from '../../tools/egret-migrate/shaders/bench-page.mjs';
import { combineShaders, shaderFile } from '../../tools/egret-migrate/shaders/convert.mjs';
import { gatherShaders, momentsOf, motionOf } from '../../tools/egret-migrate/shaders/evidence.mjs';
import { tellShaders, watchShaders } from '../../tools/egret-migrate/shaders/evidence-page.mjs';
import { isSoftware, judgeMoments, judgeUse, withUse } from '../../tools/egret-migrate/shaders/judge.mjs';
import { readShaders } from '../../tools/egret-migrate/shaders/project.mjs';
import { findFilters } from '../../tools/egret-migrate/shaders/find.mjs';

const compiler = process.env.EGRET_MIGRATE_TYPESCRIPT;
const compiles = { skip: !compiler && 'Set EGRET_MIGRATE_TYPESCRIPT to a TypeScript 5 package.' };
const ts = compiler && createRequire(import.meta.url)(compiler);

function folder(t, files = {}) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'egret5-shaders-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}
const EGRET = `declare namespace egret {
  class CustomFilter { constructor(vertex: string, fragment: string, uniforms?: any); uniforms: any; padding: number }
  class Tween { static get(target: any): any }
  const Event: any;
}`;
/** Every filter in sources that are given by their names, as `study` finds them. `res` are the files of the resources. */
function find(sources, res = {}) {
  const host = ts.createCompilerHost({}),
    files = new Map(Object.entries({ ...sources, 'egret.d.ts': EGRET }).map(([name, text]) => [`/${name}`, text]));
  const { fileExists } = host;
  host.getSourceFile = (name, target) =>
    files.has(name) ? ts.createSourceFile(name, files.get(name), target, true) : undefined;
  host.fileExists = name => files.has(name) || fileExists(name);
  const program = ts.createProgram([...files.keys()], { noLib: true, types: [], noEmit: true }, host);
  return findFilters({
    ...{ ts, checker: program.getTypeChecker() },
    sources: program.getSourceFiles().filter(one => !one.isDeclarationFile),
    fileOf: one => one.fileName.slice(1),
    read: name => (res[name] === undefined ? undefined : { file: `resource/${name}`, text: res[name] })
  });
}

const VERTEX = `attribute vec2 aVertexPosition;
attribute vec2 aTextureCoord;
attribute vec2 aColor;
uniform vec2 projectionVector;
varying vec2 vTextureCoord;
varying vec4 vColor;
const vec2 center = vec2(-1.0, 1.0);
void main(void) {
  gl_Position = vec4((aVertexPosition / projectionVector) + center, 0.0, 1.0);
  vTextureCoord = aTextureCoord;
  vColor = vec4(aColor.x, aColor.x, aColor.x, aColor.x);
}`;
const SWEEP = `precision mediump float;
varying vec2 vTextureCoord;
varying vec4 vColor;
uniform sampler2D uSampler;
uniform float time;
void main(void) {
  vec4 fg = texture2D(uSampler, vTextureCoord);
  fg.rgb += sin(time + vTextureCoord.x * 2.0) * 0.1;
  gl_FragColor = fg * vColor;
}`;
const quoted = text =>
  text
    .split('\n')
    .map(line => JSON.stringify(line + '\n'))
    .join(' +\n    ');
const text = value => ({ text: value, marks: [] });
test('shader checks use the engine shipped in Wing pages even after the web export renames its modules', t => {
  const vendor = 'vendor/egret/egret2d';
  const web = folder(t, { [vendor + '.js']: 'export {};', 'archive/egret2d.mjs': 'export {};' });
  assert.equal(engineOf(web), path.join(web, vendor + '.js'));
  fs.writeFileSync(path.join(web, vendor + '.mjs'), 'export {};');
  assert.equal(engineOf(web), path.join(web, vendor + '.mjs'));
  const classic = folder(t, { 'lib/egret2d.mjs': 'export {};' });
  assert.equal(engineOf(classic), path.join(classic, 'lib/egret2d.mjs'));
  assert.equal(engineOf(folder(t, { 'assets/egret2d.js': 'unrelated' })), undefined);
});

const about = (more = {}) => ({
  ...{ file: 'src/View.ts', line: 10, column: 3, class: 'View', method: 'open', holder: 'sweep' },
  ...{
    vertex: text(VERTEX),
    fragment: text(SWEEP),
    uniforms: { time: 0 },
    startsAt: {},
    changes: [],
    worn: [],
    inner: []
  },
  ...more
});
const codes = notes => notes.map(one => one.code);

test(
  'a source is put together from sums, lists, templates, static members and files, and each line leads back',
  compiles,
  () => {
    const [sum, list, member, file, template] = find(
      {
        'src/A.ts': `class Shaders {
  static wave = {
    frag: ["precision mediump float;",
      "uniform float time;", // the seconds
      "void main() {",
      "  gl_FragColor = vec4(time);",
      "}"].join("\\n")
  };
  static readonly LIMIT = 4;
}
const vertex = "one\\n" +
  "two\\n" +
  "three";
const a = new egret.CustomFilter(vertex, "x\\n" + "y", { time: 0 });
const b = new egret.CustomFilter(vertex, ["p", "q"].join("\\n"), { at: { x: 1, y: -2 }, on: true });
const c = new egret.CustomFilter(vertex, Shaders.wave.frag, { time: Math.PI });
const d = new egret.CustomFilter(vertex, RES.getRes("wave_frag"));
const e = new egret.CustomFilter(vertex, \`#define STEPS \${Shaders.LIMIT}
void main() {
  gl_FragColor = vec4(1.0);
}\`);
declare const RES: any;`
      },
      { wave_frag: 'first\r\nsecond' }
    );
    assert.equal(sum.vertex.text, 'one\ntwo\nthree');
    assert.deepEqual(
      sum.vertex.marks.map(one => one.line),
      [11, 12, 13]
    );
    assert.equal(sum.fragment.text, 'x\ny');
    assert.deepEqual([list.fragment.text, list.uniforms], ['p\nq', { at: { x: 1, y: -2 }, on: true }]);
    assert.equal(member.fragment.text.split('\n').length, 5);
    assert.deepEqual(
      member.fragment.marks.map(one => one.line),
      [3, 4, 5, 6, 7]
    );
    assert.equal(member.uniforms.time, Math.PI);
    assert.deepEqual(
      [file.fragment.text, file.fragment.marks[1].file, file.fragment.marks[1].line],
      ['first\nsecond', 'resource/wave_frag', 2]
    );
    assert.match(template.fragment.text, /^#define STEPS 4\nvoid main/);
    assert.equal(template.fragment.marks.at(-1).line, 21);
  }
);

test('a class of the game and a function that is handed the source are followed to every source', compiles, () => {
  const found = find({
    'src/A.ts': `class Glow extends egret.CustomFilter {
  constructor(power: number) { super("v", "glow", { power: 1 }); }
  step() { this.uniforms.power += 0.5; }
}
function make(source: string) { return new egret.CustomFilter("v", source, { time: 0 }); }
make("one"); make("two"); new Glow(2);
class CustomFilter {}
new CustomFilter();
const later = new egret.CustomFilter("v", window["shader"], {});
declare const window: any;`
  });
  assert.deepEqual(
    found.map(one => one.fragment.text ?? one.fragment.why),
    ['glow', 'one', 'two', 'no-value']
  );
  assert.equal(found[0].extended, 'Glow');
  assert.deepEqual([found[0].changes[0].name, found[0].changes[0].by], ['power', 0.5]);
  assert.deepEqual(
    found.slice(1, 3).map(one => one.call.line),
    [6, 6]
  );
  assert.equal(found[3].fragment.where.line, 9);
});

test('what moves a uniform is known with its step, its clock and where it begins again', compiles, () => {
  const [one, two] = find({
    'src/A.ts': `class View {
  sweep = new egret.CustomFilter("v", "f", { time: 0, at: { x: 0, y: 0 } });
  wave: egret.CustomFilter;
  img: any;
  addEventListener(a: any, b: any, c: any) {}
  open() {
    this.wave = new egret.CustomFilter("v", "g", { age: 0, power: 1 });
    this.wave.padding = 12;
    this.img.filters = [this.sweep, this.wave];
    this.addEventListener(egret.Event.ENTER_FRAME, this.onFrame, this);
    egret.Tween.get(this.wave.uniforms).to({ power: 0 }, 400);
  }
  onFrame(dt: number) {
    this.sweep.uniforms.time += 0.05;
    if (this.sweep.uniforms.time > 1) this.sweep.uniforms.time = 0;
    this.sweep.uniforms["at"].x = this.sweep.uniforms["at"].x - 2;
    const u = this.wave.uniforms;
    u.age += dt / 1000;
  }
}`
  });
  assert.deepEqual(
    one.changes.map(({ name, member, how, by, clock, limit }) => ({ name, member, how, by, clock, limit })),
    [
      { name: 'time', member: undefined, how: '+=', by: 0.05, clock: 'frame', limit: { above: 1, to: 0 } },
      { name: 'time', member: undefined, how: '=', by: 0, clock: 'frame', limit: undefined },
      { name: 'at', member: 'x', how: '-=', by: 2, clock: 'frame', limit: undefined }
    ]
  );
  assert.deepEqual(
    two.changes.map(({ name, how, clock, ms }) => [name, how, clock, ms]),
    [
      ['power', 'tween', 'time', 400],
      ['age', '+=', 'time', undefined]
    ]
  );
  assert.deepEqual([two.padding, one.worn[0].on, one.worn[0].among], [12, 'this.img', 2]);
});

test(
  'a shader becomes one file that TypeScript takes, begins as the original and goes on as fast',
  compiles,
  async t => {
    const twice = [
        about({
          changes: [
            {
              name: 'time',
              how: '+=',
              by: 0.05,
              clock: 'frame',
              limit: { above: 1, to: 0 },
              file: 'src/View.ts',
              line: 20
            }
          ]
        }),
        about({ line: 40 })
      ],
      [entry, ...others] = combineShaders(twice);
    assert.deepEqual(
      [others.length, entry.name, entry.status, entry.places.length],
      [0, 'view-sweep', 'automatic', 2].map((v, i) => (i === 1 ? entry.name : v))
    );
    assert.match(entry.name, /^[a-z][a-z\d-]*$/);
    const made = shaderFile(entry, { frameRate: 30 });
    assert.match(made.file, /^src\/shaders\/[a-z\d-]+\.ts$/);
    assert.match(made.text, /import \{ CustomFilter \} from '@egret\/engine\/shader2d';/);
    assert.ok(made.text.includes(SWEEP), 'the source stays as it was');
    assert.doesNotMatch(made.text, /aVertexPosition/, 'the usual vertex shader is left to the engine');
    assert.match(made.text, /1\.5 in a second/);
    assert.match(made.text, /createShader2D\(\{/);
    const dir = folder(t, {
      'shader.ts': made.text,
      'engine.d.ts':
        "declare module '@egret/engine/shader2d' { export class CustomFilter { constructor(vertex: string, fragment: string, uniforms?: Record<string, unknown>); readonly uniforms: Record<string, unknown>; padding: number } }"
    });
    const program = ts.createProgram([path.join(dir, 'shader.ts'), path.join(dir, 'engine.d.ts')], {
      ...{ strict: true, noEmit: true, types: [], target: ts.ScriptTarget.ES2022 },
      module: ts.ModuleKind.ESNext
    });
    assert.deepEqual(
      ts.getPreEmitDiagnostics(program).map(one => ts.flattenDiagnosticMessageText(one.messageText, ' ')),
      []
    );
    const stand = `class CustomFilter { constructor(vertex, fragment, uniforms) { Object.assign(this, { vertex, fragment, uniforms, padding: 0 }); } }\n`,
      script = stand + stripTypeScriptTypes(made.text).replace(/^import .*$/m, ''),
      file = await import(`data:text/javascript,${encodeURIComponent(script)}`),
      filter = file[made.create]({ time: 0.5 });
    assert.deepEqual([filter.vertex, filter.fragment, filter.uniforms], ['', SWEEP, { time: 0.5 }]);
    assert.notEqual(file[made.create]().uniforms, file[made.create]().uniforms);
    file[made.advance](filter, 0.2);
    assert.ok(Math.abs(filter.uniforms.time - 0.8) < 1e-9);
    file[made.advance](filter, 0.2);
    assert.equal(filter.uniforms.time, 0);
  }
);

test('what no rule can carry over is said with the line of the sources, the line of the shader and the next step', () => {
  const marks = source => {
    const lines = source.split('\n');
    let at = 0;
    return {
      text: source,
      marks: lines.map((line, i) => ({
        at: (at += i ? lines[i - 1].length + 1 : 0),
        file: 'src/View.ts',
        line: 100 + i
      }))
    };
  };
  const second = SWEEP.replace('uniform float time;', 'uniform float time;\nuniform sampler2D noise;').replace(
    '* 0.1;',
    '* 0.1 * texture2D(noise, vTextureCoord).r;'
  );
  const [picture] = combineShaders([about({ fragment: marks(second) })]);
  assert.equal(picture.status, 'manual');
  const note = picture.notes.find(one => one.code === 'SHADER_SECOND_PICTURE');
  assert.deepEqual([note.file, note.line, note.shaderLine, note.stage], ['src/View.ts', 105, 6, 'fragment']);
  assert.match(note.next.en, /textures: \{ noise/);
  assert.match(note.next.zh, /createShader2D/);

  const moving = VERTEX.replace('+ center,', '+ center + vec2(sin(aVertexPosition.x), 0.0),');
  const [shaking] = combineShaders([about({ vertex: marks(moving) })]);
  assert.equal(shaking.status, 'manual');
  assert.equal(shaking.notes.find(one => one.code === 'SHADER_VERTEX_MOVES').line, 107);

  const [unknown] = combineShaders([
    about({ fragment: { why: 'parameter', where: { file: 'src/View.ts', line: 7 }, code: 'source' } })
  ]);
  assert.deepEqual(
    [unknown.status, codes(unknown.notes)[0], unknown.notes[0].line],
    ['manual', 'SHADER_SOURCE_UNKNOWN', 7]
  );
  assert.equal(shaderFile(unknown), undefined);

  const [inner] = combineShaders([about({ inner: [{ name: '$fragmentSrc', file: 'src/View.ts', line: 30 }] })]);
  assert.deepEqual([inner.status, inner.notes[0].line], ['manual', 30]);
  const step = { name: 'time', how: '+=', by: 0.008, file: 'src/View.ts', line: 21 },
    [there] = combineShaders([about({ changes: [step, { ...step, how: '-=', line: 25 }] })]);
  assert.deepEqual(
    [there.status, there.notes.find(one => one.level === 'attention').code],
    ['attention', 'SHADER_MOVES_ITS_OWN_WAY']
  );
  assert.equal(shaderFile(there).advance, undefined);
  // What the run measured is told to whoever writes the lines again, and where the object lay in its sheet.
  const samples = Array.from({ length: 501 }, (_, i) => ({
      at: (i * 1000) / 60,
      values: { time: 0.008 * (125 - Math.abs(125 - (i % 250))) }
    })),
    looks = { class: 'egret.Bitmap', way: 'direct', among: 1, size: [64, 32], kids: 0 },
    worn = [{ ...looks, sheet: [256, 128], piece: [32, 64, 64, 32] }],
    run = { vertex: VERTEX, fragment: SWEEP, filters: 1, ways: { direct: 9 }, padding: 0, steps: [], samples, worn },
    [told] = combineShaders([about({ changes: [step, { ...step, how: '-=', line: 25 }] })], [run]),
    of = code => told.notes.find(one => one.code === code)?.next.en;
  assert.match(
    of('SHADER_MOVES_ITS_OWN_WAY'),
    /between 0 and 1, there and back, by about 0\.008 a step, 0\.48 a second/
  );
  assert.match(of('SHADER_SHEET_COORDINATES'), /`vTextureCoord \* vec2\(0\.25, 0\.25\) \+ vec2\(0\.125, 0\.5\)`/);
  const [missing] = combineShaders([about({ uniforms: {} })]);
  assert.deepEqual([missing.status, codes(missing.notes).includes('SHADER_UNIFORM_MISSING')], ['attention', true]);
  // A value that the code works out is not one that nobody gives.
  const [worked] = combineShaders([about({ uniforms: { time: null } })]);
  assert.deepEqual(
    [worked.status, codes(worked.notes).filter(code => code.startsWith('SHADER_UNIFORM'))],
    ['attention', ['SHADER_UNIFORM_WORKED_OUT']]
  );
  for (const { notes } of [picture, shaking, unknown, inner, missing, worked])
    for (const one of notes)
      for (const words of [one.reason, one.next])
        assert.ok(words.en && words.zh, `${one.code} is said in both languages`);
  for (const { notes } of [picture, shaking, unknown, inner, missing])
    assert.doesNotMatch(
      JSON.stringify(notes),
      /序列帧|from pictures|a clip/,
      'no still picture is offered for a shader'
    );
});

test('a source that only the run knows is taken from the run', () => {
  const run = {
    ...{
      vertex: VERTEX,
      fragment: SWEEP,
      filters: 1,
      ways: { offscreen: 3 },
      padding: 4,
      texture: [40, 20],
      steps: []
    },
    samples: [0, 1, 2].map(i => ({ at: i * 33, values: { time: i / 2 } })),
    worn: [{ class: 'egret.Bitmap', way: 'offscreen', among: 1, size: [10, 5], kids: 0 }]
  };
  const [entry, ...rest] = combineShaders(
    [about({ fragment: { why: 'call', where: { file: 'src/View.ts', line: 9 }, code: 'pick()' } })],
    [run]
  );
  assert.equal(rest.length, 0);
  assert.equal(entry.fragment, SWEEP);
  assert.ok(codes(entry.notes).includes('SHADER_SOURCE_FROM_RUN'));
  assert.match(shaderFile(entry).text, /filter\.padding = 4;/);
  // One that no source of the game makes is a shader all the same.
  assert.equal(combineShaders([], [run])[0].places.length, 0);
});

test('the run tells how a number moves, where it begins again and by which clock', () => {
  const byFrame = [],
    byTime = [];
  let at = 0,
    a = 0;
  for (let i = 0; i < 40; i++) {
    at += i < 25 ? 33.3 : 66.6;
    a = a > 0.9 ? 0 : a + 0.05;
    byFrame.push({ at, values: { a, still: 3, at: { x: 1, y: a } } });
    byTime.push({ at, values: { a: at / 1000 } });
  }
  const { a: frame, 'at.y': inner, still } = motionOf(byFrame);
  assert.deepEqual([frame.by, frame.clock, frame.again > 0, frame.turns], [0.05, 'frame', true, undefined]);
  assert.deepEqual([inner.by, still], [0.05, undefined]);
  assert.equal(motionOf(byTime).a.clock, 'time');
  const moments = momentsOf(byFrame);
  assert.ok(moments.length >= 3);
  assert.equal(new Set(moments.map(one => one.values.a)).size, moments.length);
  assert.equal(momentsOf(byFrame.map(one => ({ ...one, values: { still: 3 } }))).length, 1);
  assert.equal(gatherShaders([{ told: [], pictures: [] }]).length, 0);
});

test('the page function hears of every draw with a shader and changes none', t => {
  const page = { performance: { now: () => 5 } };
  class CustomFilter {
    type = 'custom';
    padding = 0;
    constructor(vertex, fragment, uniforms) {
      Object.assign(this, { $vertexSrc: vertex, $fragmentSrc: fragment, uniforms });
    }
  }
  class WebGLRenderContext {
    drawTargetWidthFilters(filters) {
      for (const one of filters) this.syncUniforms(null, one, 80, 40);
      return 'drawn';
    }
    syncUniforms(_, filter, width) {
      return [filter.uniforms.time, width];
    }
  }
  class WebGLRenderer {
    context = new WebGLRenderContext();
    drawWithFilter(object) {
      const answer =
        object.kids > 1
          ? this.context.drawTargetWidthFilters(object.$filters)
          : this.context.syncUniforms(null, object.$filters[0], 256, 256);
      assert.ok(answer);
      return 1;
    }
  }
  class HTMLCanvasElement {
    getContext(kind) {
      return `a ${kind} context`;
    }
  }
  const names = { window: page, HTMLCanvasElement };
  for (const [name, value] of Object.entries(names)) {
    const own = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    t.after(() => (own ? Object.defineProperty(globalThis, name, own) : delete globalThis[name]));
  }
  watchShaders();
  page.egret = {
    web: { WebGLRenderer, WebGLRenderContext },
    CustomFilter,
    Texture: class {},
    getQualifiedClassName: () => 'egret.Bitmap'
  };
  assert.equal(new HTMLCanvasElement().getContext('webgl'), 'a webgl context');
  const renderer = new WebGLRenderer(),
    sweep = new CustomFilter('v', 'f', { time: 0, at: { x: 1, y: 2 } }),
    asked = [],
    // What a debug build of Egret 5 answers with a warning, which the study would take for a trouble of the game.
    stage = Object.defineProperties(
      {},
      Object.fromEntries(['alpha', 'cacheAsBitmap'].map(name => [name, { get: () => void asked.push(name) }]))
    ),
    layer = { alpha: 0.25, cacheAsBitmap: true, parent: stage, stage },
    alone = { $filters: [sweep], width: 10, height: 5, parent: layer, stage },
    group = { $filters: [sweep], kids: 2, numChildren: 2, width: 20, height: 5, alpha: 0.5, name: 'group' };
  let now = 0;
  page.__compare = {
    get now() {
      return now;
    }
  };
  for (let i = 0; i < 4; i++) {
    now += 33;
    renderer.drawWithFilter(i < 2 ? alone : group);
    sweep.uniforms.time += 0.5;
  }
  const [told, ...others] = tellShaders();
  assert.equal(others.length, 0);
  assert.deepEqual([told.vertex, told.fragment, told.ways], ['v', 'f', { direct: 2, offscreen: 2 }]);
  assert.deepEqual(
    told.samples.map(one => one.values.time),
    [0, 0.5, 1, 1.5]
  );
  assert.deepEqual(told.samples[0].values.at, { x: 1, y: 2 });
  assert.deepEqual(
    told.worn.map(one => [one.way, one.kids, one.alpha, one.cached]),
    [
      ['direct', 0, 0.25, true],
      ['offscreen', 2, 0.5, undefined]
    ]
  );
  assert.deepEqual(asked, []);
});

/** A picture of which so many columns are bright, from a place on: what a sweep looks like at a moment. */
function picture(from, shade = 250, width = 40, height = 10) {
  const data = new Uint8Array(width * height * 4).fill(255);
  for (let i = 0; i < width * height; i++) {
    const x = i % width,
      value = from !== undefined && x >= from && x < from + 8 ? shade : 60;
    data.fill(value, i * 4, i * 4 + 3);
  }
  return { width, height, data };
}
const CARD = 'ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)';
const side = (places, more) => ({ plain: picture(), frames: places.map(one => picture(one)), renderer: CARD, ...more });

test('a shader passes only when both sides show the same at three moments or more, and both move', () => {
  const old = side([0, 10, 20]);
  assert.equal(judgeMoments({ old, next: side([0, 10, 20]) }).status, 'same');
  const off = judgeMoments({ old, next: side([0, 11, 20]) });
  assert.deepEqual([off.status, codes(off.reasons)], ['different', ['SHADER_PICTURE_DIFFERS']]);
  const paler = judgeMoments({ old, next: { ...side([]), frames: [0, 10, 20].map(one => picture(one, 246)) } });
  assert.equal(paler.status, 'same', 'a few steps of 255 are rounding');
});

test('a still picture in the place of a shader is refused, even one that is right at a moment', () => {
  const old = side([0, 2, 4]),
    still = judgeMoments({ old, next: side([2, 2, 2]) });
  assert.equal(still.status, 'different');
  assert.ok(codes(still.reasons).includes('SHADER_NEW_STANDS_STILL'));
  const none = judgeMoments({ old, next: side([undefined, undefined, undefined]) });
  assert.ok(codes(none.reasons).includes('SHADER_NEW_NO_EFFECT'));
});

test('an original that did not move, showed no effect or gave too few moments proves nothing', () => {
  const next = side([5, 5, 5]);
  for (const [old, code] of [
    [side([5, 5, 5]), 'SHADER_OLD_STOOD_STILL'],
    [side([undefined, undefined, undefined]), 'SHADER_OLD_NO_EFFECT'],
    [side([0, 10]), 'SHADER_FEW_MOMENTS'],
    [{ trouble: 'no WebGL' }, 'SHADER_OLD_NOT_DRAWN']
  ]) {
    const judged = judgeMoments({ old, next });
    assert.deepEqual([judged.status, codes(judged.reasons)], ['not compared', [code]]);
  }
  // One whose numbers never change in the original has a single moment, and that is enough.
  assert.equal(judgeMoments({ old: side([5]), next: side([5]), still: true }).status, 'same');
});

test('the graphics card is named, and software is no word on a real device', () => {
  assert.deepEqual(
    [
      CARD,
      'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)',
      'llvmpipe (LLVM 15)',
      ''
    ].map(isSoftware),
    [false, true, true, true]
  );
  const judged = judgeMoments({ old: side([0, 10, 20]), next: side([0, 10, 20], { renderer: 'SwiftShader' }) });
  assert.deepEqual([judged.status, judged.software, judged.renderer.old], ['same', true, CARD]);
  assert.match(shaderLines(judged).flat().join('\n'), /不能当作真机结论/);
});

test('a shader that the game does not wear, or never moves, is not done', () => {
  const judged = judgeMoments({ old: side([0, 10, 20]), next: side([0, 10, 20]) }),
    use = given => withUse(judged, judgeUse(given));
  assert.deepEqual(
    [use({ worn: [], wasWorn: true }).status, use({ worn: [], wasWorn: false }).status],
    ['different', 'same']
  );
  assert.equal(
    use({ worn: [[{ time: 1 }, { time: 1 }]], wasWorn: true }).reasons.at(-1).code,
    'SHADER_NUMBERS_STAND_STILL'
  );
  assert.equal(use({ worn: [[{ time: 1 }, { time: 2 }]], wasWorn: true }).status, 'same');
  // One look at it says that it is worn, and nothing of whether it moves.
  const glimpsed = use({ worn: [[{ time: 1 }], [{ time: 1 }]], wasWorn: true });
  assert.deepEqual([glimpsed.status, glimpsed.use.status, glimpsed.reasons.length], ['same', 'glimpsed', 0]);
});

test('what the stage wears is looked at all the while, and a few numbers of each effect are kept', () => {
  const after = [],
    page = vm.createContext({ __compare: { after } });
  vm.runInContext('var window = this;', page);
  const ask = run => JSON.parse(vm.runInContext(`JSON.stringify((${run})())`, page)),
    node = (children, more) => ({ numChildren: children.length, getChildAt: n => children[n], ...more }),
    [sweep, still, brief, never, waves] = ['time', 'glow', 'time', 'time', 'wave'].map(name => ({
      uniforms: { [name]: 1, ...(name === 'wave' && { at: { x: 1 } }) }
    })),
    step = frames => {
      for (let i = 0; i < frames; i++) {
        sweep.uniforms.time++;
        waves.uniforms.at.x++;
        for (const run of after) run();
      }
    },
    show = (...children) => {
      const ui = {};
      ui.parent = node([ui, ...children]);
      page.__wingController = { runtime: { rawGame: { ui } } };
    };
  // A page that was not prepared wears nothing that anybody knows of, and neither does one without a game.
  assert.deepEqual(ask(wornShaders), []);
  vm.runInContext(`(${keepWorn})()`, page);
  step(9);
  assert.deepEqual(ask(wornShaders), []);
  const rest = [
    node([node([], { filters: [sweep] })], { filters: [] }),
    node([], { filters: [still, { blur: 4 }] }),
    node([], { filters: [never], visible: false }),
    node([], { material: waves })
  ];
  show(...rest);
  step(40);
  // Nobody takes a picture while this one is there.
  show(...rest, node([], { filters: [brief] }));
  step(4);
  show(...rest);
  step(40);
  const looks = gatherLooks([ask(wornShaders), ask(wornShaders).map(one => ({ ...one, id: `later ${one.id}` }))]);
  assert.equal(looks.length, 8);
  assert.deepEqual(
    looks.slice(0, 4).map(one => [one.names, one.looks]),
    [
      [['glow'], [1, 1, 1].map(glow => ({ glow }))],
      [['wave', 'at'], [14, 18, 22].map(x => ({ wave: 1, at: { x } }))],
      [['time'], [14, 18, 22].map(time => ({ time }))],
      [['time'], [{ time: 1 }]]
    ]
  );
  assert.deepEqual(
    looks.slice(0, 4).map(one => judgeUse({ worn: [one.looks], wasWorn: true }).status),
    ['stands still', 'moves', 'moves', 'glimpsed']
  );
});

test('the new side of an effect is drawn over a smooth picture, and over two as one group', async t => {
  const dir = folder(t, {
      'engine.mjs': `class Holder { children = []; addChild(one) { this.children.push(one); } }
export class Sprite extends Holder {}
export class Bitmap { constructor(texture) { this.texture = texture; } }
export const createSharedMaterial2D = given => given;
export const play = ({ setup }) =>
  setup({ browser: { backend: 'webgl2', loadTexture: async picture => picture }, world: new Holder() });`,
      'sweep.mjs': 'export const createSweepFilter = () => ({ uniforms: {} });'
    }),
    [engine, module] = ['engine.mjs', 'sweep.mjs'].map(name => pathToFileURL(path.join(dir, name)).href),
    { setTimeout: wait } = globalThis,
    page = {
      window: {},
      document: { createElement: () => ({ style: {} }), body: { append() {} } },
      // The page gives the engine twenty seconds to start. The process does not wait for that.
      setTimeout: (...given) => wait(...given).unref()
    };
  for (const [name, value] of Object.entries(page)) {
    const own = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    t.after(() => (own ? Object.defineProperty(globalThis, name, own) : delete globalThis[name]));
  }
  for (const [way, sizes] of Object.entries({ direct: [1], offscreen: [1, 0.0001] })) {
    const given = { create: 'createSweepFilter', padding: 3, picture: 'sweep.png', width: 40, height: 10, ground: 0 };
    assert.deepEqual(await openNewShader({ engine, module, way, ...given }), { backend: 'webgl2' });
    const { wear } = page.window.__shaderBench;
    assert.deepEqual([wear.x, wear.children.map(one => one.scaleX)], [3, sizes]);
    // An enlarged picture would show its dots as squares otherwise, which no game that was written anew does.
    for (const one of wear.children) assert.deepEqual(one.sharedMaterial, { filter: 'linear-srgb' });
  }
});

function shaderReview(t, { ways = { direct: 9 }, padding = 0, others = false } = {}) {
  const run = {
      ...{
        filters: 1,
        ways,
        padding,
        texture: [40, 10],
        worn: [],
        begins: { time: 0 },
        moves: { time: {} },
        seen: 9
      },
      moments: [0, 10, 20].map(time => ({ at: time * 33, uniforms: { time } }))
    },
    shader = {
      status: 'automatic',
      notes: [],
      places: [{ file: 'src/View.ts', line: 10 }],
      uniforms: { time: 'float' },
      vertex: VERTEX,
      fragment: SWEEP
    };
  const study = folder(t, {
      'shaders.json': JSON.stringify({
        schemaVersion: 1,
        shaders: [
          { ...shader, name: 'sweep', run, picture: 'shaders/sweep.png' },
          ...(others
            ? [
                { ...shader, name: 'lost', run, picture: 'shaders/sweep.png' },
                { ...shader, name: 'unseen' }
              ]
            : [])
        ]
      })
    }),
    project = folder(t, {
      'design/shaders.json': JSON.stringify({
        shaders: [
          { name: 'sweep', file: 'src/shaders/sweep.ts', create: 'createSweepFilter' },
          { name: 'lost', file: 'src/shaders/lost.ts' }
        ]
      }),
      'src/shaders/sweep.ts': 'export {};'
    }),
    out = folder(t);
  fs.mkdirSync(path.join(study, 'shaders'));
  fs.writeFileSync(path.join(study, 'shaders/sweep.png'), encodePng(picture()));
  return { study, project, out };
}

test('a review draws every shader of the study with the numbers that the original had', async t => {
  const { study, project, out } = shaderReview(t, { others: true });
  const asked = [],
    draw = isStill => async (name, plan) => {
      assert.equal(plan.next.way, plan.old.way, 'both sides draw it straight, or both over an offscreen picture');
      asked.push([name, plan.name, plan.old.moments.map(one => one.time), plan.size]);
      const places = plan.next.moments.map(one => (isStill && name === 'new' ? 0 : one.time));
      return { plain: encodePng(picture()), frames: places.map(one => encodePng(picture(one))), renderer: CARD };
    };
  const seen = [{ names: ['time'], looks: [{ time: 1 }, { time: 2 }] }];
  const [sweep, lost, unseen] = await compareShaders({
    study,
    project,
    out,
    seen,
    wasWorn: [SWEEP],
    draw: draw(false)
  });
  assert.deepEqual(asked[0], ['old', 'sweep', [0, 10, 20], { width: 40, height: 10 }]);
  assert.deepEqual([sweep.status, sweep.moments.map(one => one.share), sweep.use.status], ['same', [0, 0, 0], 'moves']);
  assert.ok(fs.existsSync(path.join(out, 'shaders/sweep-new-3.png')));
  assert.deepEqual([lost.status, lost.reasons[0].code], ['different', 'SHADER_NEW_NOT_DRAWN']);
  assert.deepEqual([unseen.status, unseen.reasons[0].code], ['not compared', 'SHADER_NOT_SEEN']);
  const [faked] = await compareShaders({ study, project, out, seen, draw: draw(true) });
  assert.equal(faked.status, 'different');
  assert.ok(codes(faked.reasons).includes('SHADER_NEW_STANDS_STILL'));
});

// Both filters share one source and one picture. Only the offscreen program changes a column of the picture.
test('a shader drawn in both ways can differ offscreen alone', async t => {
  const { study, project, out } = shaderReview(t, { ways: { direct: 2, offscreen: 6 }, padding: 3 });
  const calls = [];
  const draw = async (side, plan) => {
    const { way, padding, moments } = side === 'old' ? plan.old : plan.next;
    calls.push([side, way, padding]);
    const shift = side === 'new' && way === 'offscreen' ? 1 : 0;
    return {
      renderer: CARD,
      backend: 'webgpu',
      plain: encodePng(picture()),
      frames: moments.map(one => encodePng(picture(one.time + shift)))
    };
  };
  const shaders = await compareShaders({ study, project, out, draw, backend: 'webgpu' });
  assert.deepEqual(calls, [
    ['old', 'direct', 0],
    ['new', 'direct', 0],
    ['old', 'offscreen', 3],
    ['new', 'offscreen', 3]
  ]);
  assert.deepEqual(
    shaders.map(one => [one.name, one.way, one.status]),
    [
      ['sweep', 'direct', 'same'],
      ['sweep', 'offscreen', 'different']
    ]
  );
  const [straight, off] = shaders;
  assert.deepEqual(
    straight.moments.map(one => one.share),
    [0, 0, 0]
  );
  assert.deepEqual(
    off.moments.map(one => one.share),
    [5, 5, 5]
  );
  assert.ok(codes(off.reasons).includes('SHADER_PICTURE_DIFFERS'));
  const saved = shaders.flatMap(one => [...one.pictures.old, ...one.pictures.new]);
  assert.equal(new Set(saved).size, 16);
  for (const file of saved) assert.ok(fs.existsSync(path.join(out, file)));
  const notes = { shaders, screens: [], states: [], sounds: { notes: [] } };
  assert.deepEqual(explain(notes, { 'shader sweep': 'Only direct was checked.' }), ['shader sweep']);
  assert.equal(off.status, 'different');
  assert.deepEqual(explain(notes, { 'shader sweep offscreen': 'Deliberately offset.' }), []);
  assert.equal(off.status, 'explained');
  assert.equal(straight.status, 'same');
});

// Egret 5 paints a group at twice its size before the shader draws it, which blurs it a little on any other screen.
test('an effect over a group is held against it at the size at which the original does not blur it', async t => {
  const { study, project, out } = shaderReview(t, { ways: { direct: 2, offscreen: 6 } }),
    asked = [],
    draw = async (side, { old, next, density }) => {
      asked.push([side, old.way, density]);
      const frames = next.moments.map(one => encodePng(picture(one.time)));
      return { plain: encodePng(picture()), frames, renderer: CARD, ...(old.way === 'offscreen' && { density: 2 }) };
    },
    shaders = await compareShaders({ study, project, out, draw });
  assert.deepEqual(asked, [
    ['old', 'direct', undefined],
    ['new', 'direct', 1],
    ['old', 'offscreen', undefined],
    ['new', 'offscreen', 2]
  ]);
  assert.deepEqual(
    shaders.map(one => [one.status, one.density]),
    [
      ['same', undefined],
      ['same', 2]
    ]
  );
});

// A separate browser page can select another backend even when the game's own page got what it asked for.
test('the command refuses a shader page on the wrong backend even with a complete ledger and no game steps', t => {
  const { study, project, out } = shaderReview(t, { ways: { offscreen: 5 } });
  const images = [undefined, 0, 10, 20].map(at => 'data:image/png;base64,' + encodePng(picture(at)).toString('base64'));
  const dir = folder(t, {
    'egret.js': '',
    'egret.web.js': '',
    'egret2d.mjs': '',
    'playwright.mjs': `
const [plain, ...frames] = ${JSON.stringify(images)};
const newPage = async () => {
  let image = plain;
  return {
    route() {}, goto() {}, on() {}, async close() {},
    async evaluate(call, input) {
      if (call.name === 'cardName') return ${JSON.stringify(CARD)};
      if (call.name === 'drawOldShader') return { plain, frames };
      if (call.name === 'openNewShader') return { backend: 'webgl2' };
      if (call.name === 'showNewShader') image = input ? frames[input.time / 10] : plain;
    },
    screenshot: async () => Buffer.from(image.split(',')[1], 'base64')
  };
};
export const chromium = { launch: async () => ({ newPage, async close() {} }) };
`
  });
  fs.writeFileSync(path.join(study, 'ledger.json'), '{"units":[]}');
  fs.writeFileSync(path.join(project, 'design/ledger.json'), '{"units":{},"differences":{"shader sweep":"Known."}}');
  const review = (backend, ...more) => {
    const destination = path.join(out, more.length ? 'without' : (backend ?? 'auto')),
      command = path.resolve(import.meta.dirname, '../../tools/egret-migrate/bin.mjs'),
      { status, stdout, stderr } = spawnSync(
        process.execPath,
        [
          command,
          'review',
          '--study',
          study,
          '--game',
          project,
          '--old',
          dir,
          '--out',
          destination,
          '--engine',
          path.join(dir, 'egret2d.mjs'),
          '--playwright',
          path.join(dir, 'playwright.mjs'),
          ...(backend ? ['--backend', backend] : []),
          ...more
        ],
        { encoding: 'utf8' }
      );
    assert.ok(stdout, stderr);
    return { exit: status, ...JSON.parse(stdout) };
  };
  const result = review('webgpu');
  assert.deepEqual([result.exit, result.status, result.ledger.status], [1, 'different', 'complete']);
  const [summary] = result.shaders;
  assert.deepEqual([summary.way, summary.backend, summary.requestedBackend], ['offscreen', 'webgl2', 'webgpu']);
  const read = file => fs.readFileSync(path.join(out, 'webgpu', file), 'utf8');
  const [one] = JSON.parse(read('review.json')).shaders;
  assert.equal(one.status, 'different');
  assert.deepEqual(codes(one.reasons), ['SHADER_BACKEND_MISMATCH']);
  assert.deepEqual(
    one.moments.map(row => row.share),
    [0, 0, 0]
  );
  assert.match(read('review.txt'), /SHADER_BACKEND_MISMATCH/);
  assert.doesNotMatch(read('review.txt'), /View undefined|original ran twice/);
  assert.match(read('index.html'), /离屏/);
  for (const backend of ['webgl2', undefined]) {
    const accepted = review(backend);
    assert.deepEqual([accepted.exit, accepted.shaders[0].status], [0, 'same']);
  }
  // Another comparison looked at them already.
  const left = review(undefined, '--no-shaders');
  assert.deepEqual([left.exit, left.shaders], [0, undefined]);
});

test('an unknown or unavailable backend cannot prove that the shader ran on WebGPU', async t => {
  const paths = shaderReview(t);
  const drawn = {
    plain: encodePng(picture()),
    frames: [0, 10, 20].map(at => encodePng(picture(at))),
    renderer: CARD
  };
  for (const reply of [drawn, { trouble: 'The WebGPU device was unavailable.' }]) {
    const [one] = await compareShaders({
      ...paths,
      backend: 'webgpu',
      draw: async side => (side === 'old' ? drawn : reply)
    });
    assert.equal(one.status, 'different');
    assert.ok(codes(one.reasons).includes('SHADER_BACKEND_MISMATCH'));
  }
});

test('a converted game keeps its CustomFilter: the engine gets the sources and reads the live numbers', () => {
  const put = [];
  class Sprite {
    set filters(value) {
      put.push([this, value]);
    }
  }
  class Engine {
    padding = 0;
    constructor(vertex, fragment, uniforms) {
      Object.assign(this, { vertex, fragment, uniforms });
    }
  }
  const shaders = engineShaders({ CustomFilter: Engine, Sprite: class extends Sprite {} }),
    ctx = createClassicFilters(new AbortController().signal, true, class {}, shaders),
    uniforms = { time: 0 },
    filter = new ctx.types.CustomFilter('v', 'f', uniforms),
    node = {};
  filter.padding = 6;
  ctx.apply(node, [filter]);
  assert.deepEqual([put[0][0] === node, put[0][1][0].vertex, put[0][1][0].padding], [true, 'v', 6]);
  assert.equal(put[0][1][0].uniforms, uniforms);
  assert.equal(filter.uniforms, uniforms);
  assert.deepEqual(ctx.read(node), [filter]);
  assert.throws(() => ctx.apply(node, [filter, new ctx.types.BlurFilter(2, 2)]), {
    code: 'LEGACY_FILTER_CHAIN_UNSUPPORTED'
  });
  ctx.apply(node, [new ctx.types.BlurFilter(2, 2)]);
  assert.deepEqual([put.at(-1)[1], node.renderEffect], [[], { blurRadius: 2 }]);
  ctx.apply(node, [filter]);
  assert.equal(node.renderEffect, undefined);
  ctx.apply(node, null);
  assert.deepEqual([put.at(-1)[1], ctx.read(node)], [[], null]);
  const older = createClassicFilters(new AbortController().signal, true, class {}, engineShaders({ Sprite }));
  assert.throws(() => new older.types.CustomFilter('v', 'f'), { code: 'LEGACY_SHADER_UNSUPPORTED' });
});

test('a report that runs nothing says of every shader what becomes of it', compiles, t => {
  const owner = folder(t, {
    'src/A.ts': `const f = ${quoted(SWEEP)};\nconst v = ${quoted(VERTEX)};\nnew egret.CustomFilter(v, f, { time: 0 });\nnew egret.CustomFilter(v, pick(), {});`,
    'src/B.ts': 'class B {}'
  });
  const [known, unknown] = readShaders({ ts, owner, files: ['src/A.ts', 'src/B.ts'] });
  assert.deepEqual([known.status, known.places[0].file], ['automatic', 'src/A.ts']);
  assert.deepEqual([unknown.status, unknown.notes[0].code], ['manual', 'SHADER_SOURCE_UNKNOWN']);
  assert.deepEqual(readShaders({ ts, owner, files: ['src/B.ts'] }), []);
});
