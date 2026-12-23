// SPDX-License-Identifier: Apache-2.0
// `egret-migrate port` on small projects written for these tests. The classic modules here are stand-ins that no test runs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { inputHashes, otherBuildSteps, supportedRelease } from '../../tools/egret-migrate/classic-project.mjs';
import { changesSince } from '../../tools/egret-migrate/compare.mjs';
import { missingForPort, runDoctor } from '../../tools/egret-migrate/doctor.mjs';
import { portProject } from '../../tools/egret-migrate/port.mjs';

const compiler = process.env.EGRET_MIGRATE_TYPESCRIPT;
const compiles = { skip: !compiler && 'Set EGRET_MIGRATE_TYPESCRIPT to a TypeScript 5 package.' };
const sha = data => createHash('sha256').update(data).digest('hex');

const bundle = `/*! Egret engine 7.4.0, browser build */
export { a as createBrowserGame, Mesh2D, b as createSharedGeometry2D, c as createSharedMaterial2D, d as copyImageData2DPixels };
`;
/** Stands in for the bundler, so that these tests run without one. */
const bundler = `export const build = async ({ minify }) => {
  const text = minify ? '/*renderer small*/' : '/* renderer */';
  return { outputFiles: [{ text, contents: Buffer.from(text) }] };
};
export const transform = async code => ({ code: '/*small*/' + code });
`;
const page = (settings, scripts) => `<!DOCTYPE html>
<html><head><title>game</title></head><body>
<div style="margin: auto" class="egret-player" ${settings}></div>
${scripts}
</body></html>
`;
const start =
  'data-entry-class="Main" data-content-width="640" data-content-height="1136" data-scale-mode="fixedWidth"';
const loader = `<script>
  var xhr = new XMLHttpRequest();
  xhr.open('GET', './manifest.json?v=' + Math.random(), true);
  xhr.addEventListener('load', function () { egret.runEgret({ renderMode: "webgl", audioType: 0 }); });
  xhr.send(null);
</script>`;
const listed = keys => keys.map(key => `<script egret="lib" src="${key}"></script>`).join('\n');

const files = {
  'egretProperties.json': {
    engineVersion: '5.4.1',
    compilerVersion: '5.4.1',
    template: {},
    target: { current: 'web' },
    eui: { exmlRoot: ['resource/eui_skins'], themes: ['resource/default.thm.json'] },
    modules: [{ name: 'egret' }, { name: 'eui' }, { name: 'glide', path: './libs/glide' }]
  },
  'tsconfig.json': { compilerOptions: { target: 'es5', outDir: 'bin-debug' }, include: ['src', 'libs'] },
  'index.html': page(start, loader),
  'template/web/index.html': page(start, loader),
  'manifest.json': {
    initial: [
      'libs/modules/egret/egret.js',
      'libs/modules/egret/egret.web.js',
      'libs/modules/eui/eui.js',
      'libs/glide/bin/glide.js'
    ],
    game: ['bin-debug/Base.js', 'bin-debug/Main.js']
  },
  'libs/modules/egret/egret.js': 'egret.Capabilities.engineVersion = "5.4.1"; // egret',
  'libs/modules/egret/egret.min.js': '/*egret small*/',
  'libs/modules/egret/egret.web.js': '// egret.web',
  'libs/modules/egret/egret.web.min.js': '/*egret.web small*/',
  'libs/modules/eui/eui.js': '// eui',
  'libs/glide/bin/glide.js': '// glide',
  'src/Base.ts': 'class Base {}',
  'src/Main.ts': 'class Main extends Base {}',
  'bin-debug/Base.js': '// Base, compiled',
  'bin-debug/Main.js': '// Main, compiled',
  'resource/default.res.json': { groups: [], resources: [] },
  'resource/default.thm.json': {
    skins: {},
    autoGenerateExmlsList: true,
    exmls: ['resource/eui_skins/Old.exml', 'resource/eui_skins/Panel.exml']
  },
  'resource/eui_skins/Panel.exml': '<e:Skin class="PanelSkin" xmlns:e="http://ns.egret.com/eui"/>',
  'resource/eui_skins/Label.exml': '<e:Skin class="LabelSkin" xmlns:e="http://ns.egret.com/eui"/>',
  'resource/assets/dot.png': 'not a picture',
  'README.md': 'About the game'
};

function workshop(t, changes = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'egret5-port-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const root = path.join(dir, 'game');
  const write = (key, data) => {
    const file = path.join(root, key);
    if (data === null) return fs.rmSync(file, { force: true });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data));
  };
  for (const [key, data] of Object.entries({ ...files, ...changes })) write(key, data);
  const tool = (name, text) => {
    fs.writeFileSync(path.join(dir, name), text);
    return path.join(dir, name);
  };
  const options = {
    source: root,
    out: path.join(dir, 'ported'),
    engine: tool('egret2d.mjs', bundle),
    esbuild: tool('bundler.mjs', bundler),
    // No compiler unless a test asks for the real one: the scripts of the last classic build are used.
    typescript: path.join(dir, 'no-compiler')
  };
  const read = key => fs.readFileSync(path.join(options.out, 'web', key), 'utf8');
  return {
    dir,
    root,
    write,
    tool,
    options,
    read,
    record: () => JSON.parse(fs.readFileSync(path.join(options.out, 'port.json'), 'utf8'))
  };
}
const codes = list => list.map(({ code }) => code).sort();
const refused = run =>
  run.then(
    () => assert.fail('The port was not refused.'),
    error => {
      assert.equal(error.code, 'PORT_REFUSED', error.stack);
      return error.details;
    }
  );

test('a port keeps the project as it is and lists the renderer right after the classic browser module', async t => {
  const { options, read, record, dir, root } = workshop(t);
  const before = inputHashes(root, 'project'),
    report = await portProject(options);
  assert.equal(report.status, 'ported');
  assert.deepEqual(JSON.parse(read('manifest.json')), {
    initial: [
      'libs/modules/egret/egret.js',
      'libs/modules/egret/egret.web.js',
      'js/egret7-classic.js',
      'libs/modules/eui/eui.js',
      'libs/glide/bin/glide.js'
    ],
    game: ['bin-debug/Base.js', 'bin-debug/Main.js']
  });
  assert.equal(read('index.html'), files['index.html']);
  assert.equal(read('js/egret7-classic.js'), '/* renderer */');
  assert.equal(read('js/egret7-engine.js'), bundle);
  for (const key of ['libs/modules/egret/egret.js', 'libs/glide/bin/glide.js', 'resource/assets/dot.png'])
    assert.equal(read(key), files[key]);
  // Neither its sources nor what nothing names.
  for (const key of ['src', 'README.md', 'egretProperties.json', 'template'])
    assert.equal(fs.existsSync(path.join(options.out, 'web', key)), false, key);
  const theme = JSON.parse(read('resource/default.thm.json'));
  assert.deepEqual(theme.exmls, ['resource/eui_skins/Panel.exml', 'resource/eui_skins/Label.exml']);
  assert.deepEqual(codes(report.notes), ['PORT_COMPILED_SCRIPTS', 'PORT_FILES_LEFT', 'PORT_THEME_LIST']);

  const { files: hashes, source, engine, renderer, kept, game } = record();
  assert.deepEqual(source.start, {
    'entry-class': 'Main',
    'content-width': '640',
    'content-height': '1136',
    'scale-mode': 'fixedWidth'
  });
  assert.equal(source.engine, '5.4.1');
  assert.equal(source.renderMode, 'webgl');
  assert.deepEqual([engine.version, engine.sha256, renderer.backend], ['7.4.0', sha(bundle), 'webgl2']);
  assert.deepEqual(
    kept.scripts.map(({ module }) => module),
    ['egret', 'egret', 'eui', 'glide']
  );
  assert.equal(game.scripts, 2);
  for (const [key, value] of Object.entries(hashes)) assert.equal(value, sha(read(key)));
  assert.equal(Object.keys(hashes).length, 8);
  assert.deepEqual(inputHashes(root, 'project'), before);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['bundler.mjs', 'egret2d.mjs', 'game', 'ported']);
});

test('a page that lists its scripts gets the renderer and the scripts of the game where they were', async t => {
  const scripts = [
    'libs/modules/egret/egret.js',
    'libs/modules/egret/egret.web.js',
    'libs/modules/eui/eui.js',
    'libs/glide/bin/glide.js'
  ];
  const { options, read } = workshop(t, {
    'manifest.json': null,
    'index.html': page(start, listed(scripts) + '\n' + listed(['bin-debug/Base.js', 'bin-debug/Main.js'])),
    'template/web/index.html': null
  });
  await portProject({ ...options, backend: 'webgpu' });
  assert.deepEqual(
    [...read('index.html').matchAll(/src="([^"]+)"/g)].map(([, src]) => src),
    [...scripts.slice(0, 2), 'js/egret7-classic.js', ...scripts.slice(2), 'bin-debug/Base.js', 'bin-debug/Main.js']
  );
  assert.equal(fs.existsSync(path.join(options.out, 'web/manifest.json')), false);
  assert.match(read('js/egret7-classic.js'), /^window\.egret7Options = \{"backend":"webgpu"\};/);
  const release = await portProject({ ...options, out: options.out + '-2', release: true });
  assert.deepEqual(
    [...fs.readFileSync(release.open, 'utf8').matchAll(/src="([^"]+)"/g)].map(([, src]) => src),
    [
      'js/egret.min.js',
      'js/egret.web.min.js',
      'js/egret7-classic.js',
      'js/eui.min.js',
      'js/glide.min.js',
      'js/main.min.js'
    ]
  );
});

test('a port that fails half way leaves nothing behind', async t => {
  const { options, dir, tool } = workshop(t);
  const broken = tool(
    'broken.mjs',
    bundler.replace("({ code: '/*small*/' + code })", "{ throw new Error('no ' + code); }")
  );
  await assert.rejects(portProject({ ...options, esbuild: broken, release: true }), /no \/\/ eui/);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['broken.mjs', 'bundler.mjs', 'egret2d.mjs', 'game']);
});

test('a release is one script, with small modules and the text of every skin in the theme', async t => {
  const { options, read } = workshop(t);
  const report = await portProject({ ...options, release: true });
  assert.deepEqual(JSON.parse(read('manifest.json')), {
    initial: ['js/egret.min.js', 'js/egret.web.min.js', 'js/egret7-classic.js', 'js/eui.min.js', 'js/glide.min.js'],
    game: ['js/main.min.js']
  });
  assert.equal(read('js/egret.min.js'), '/*egret small*/');
  assert.equal(read('js/eui.min.js'), '/*small*/// eui');
  assert.equal(read('js/main.min.js'), '/*small*/// Base, compiled\n;\n// Main, compiled');
  assert.equal(read('js/egret7-classic.js'), '/*renderer small*/');
  assert.deepEqual(JSON.parse(read('resource/default.thm.json')).exmls, [
    { path: 'resource/eui_skins/Panel.exml', content: files['resource/eui_skins/Panel.exml'] },
    { path: 'resource/eui_skins/Label.exml', content: files['resource/eui_skins/Label.exml'] }
  ]);
  assert.equal(report.mode, 'release');
});

test('everything that stops a port is told at once, and nothing is written', async t => {
  const { options, dir, tool } = workshop(t, {
    'libs/modules/eui/eui.js': null,
    'libs/glide/bin/glide.js': null,
    'bin-debug/Main.js': null,
    'manifest.json': '{ "initial": [',
    'index.html': '<div class="egret-player" data-entry-class="Main"></div>'
  });
  const { problems } = await refused(
    portProject({ ...options, engine: tool('old.mjs', '/*! Egret engine 7.0.2 */\nexport { createBrowserGame };') })
  );
  assert.deepEqual(codes(problems), [
    'PORT_ENGINE',
    'PORT_JSON',
    'PORT_LIBRARY_MISSING',
    'PORT_MODULES_MISSING',
    'PORT_PAGE_SCRIPTS',
    'PORT_TYPESCRIPT'
  ]);
  const said = code => problems.find(one => one.code === code);
  assert.match(said('PORT_PAGE_SCRIPTS').message, /List egret\.web\.js in a <script> tag/);
  assert.deepEqual(said('PORT_MODULES_MISSING').modules, ['eui']);
  assert.match(said('PORT_ENGINE').message, /lacks Mesh2D, createSharedGeometry2D/);
  assert.equal(said('PORT_LIBRARY_MISSING').path, './libs/glide');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['bundler.mjs', 'egret2d.mjs', 'game', 'old.mjs']);
});

test('the output is a new folder outside of the project', async t => {
  const { options, root } = workshop(t);
  fs.mkdirSync(options.out);
  assert.deepEqual(codes((await refused(portProject(options))).problems), ['PORT_OUTPUT']);
  const inside = await refused(portProject({ ...options, out: path.join(root, 'bin-release/seven') }));
  assert.deepEqual(codes(inside.problems), ['PORT_OUTPUT']);
  assert.equal(fs.existsSync(path.join(root, 'bin-release')), false);
  const nothing = await refused(portProject({ ...options, out: options.out + '-2', source: path.join(root, 'src') }));
  assert.deepEqual(codes(nothing.problems), ['PORT_SOURCE']);
});

test('modules come from a given release, and a loader that later releases dropped has its successor', async t => {
  const old = 'egret.Capabilities.engineVersion = "5.0.14";',
    { options, root, tool, dir, read } = workshop(t, {
      'egretProperties.json': {
        ...files['egretProperties.json'],
        engineVersion: '5.0.14',
        modules: [{ name: 'egret' }, { name: 'res' }, { name: 'glide', path: './libs/glide' }]
      },
      'libs/modules/egret/egret.js': old,
      'libs/modules/eui/eui.js': null,
      'manifest.json': null
    });
  const { problems } = await refused(portProject(options));
  assert.deepEqual(codes(problems), ['PORT_ENGINE_UNSUPPORTED', 'PORT_MODULES_MISSING', 'PORT_TYPESCRIPT']);
  assert.match(problems.find(one => one.code === 'PORT_ENGINE_UNSUPPORTED').message, /--classic-modules/);
  fs.mkdirSync(path.join(dir, 'modules/egret'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'modules/assetsmanager'));
  tool('modules/egret/egret.js', 'egret.Capabilities.engineVersion = "5.3.10"; // given');
  tool('modules/egret/egret.web.js', '// egret.web, given');
  tool('modules/assetsmanager/assetsmanager.js', '// assetsmanager, given');
  fs.writeFileSync(path.join(root, 'manifest.json'), JSON.stringify({ initial: [], game: ['bin-debug/Main.js'] }));
  const report = await portProject({ ...options, classicModules: path.join(dir, 'modules') });
  assert.equal(report.source.engine, '5.3.10');
  assert.ok(codes(report.notes).includes('PORT_MODULE_REPLACED'));
  assert.ok(codes(report.notes).includes('PORT_ENGINE_VERSION'));
  assert.match(read('libs/modules/egret/egret.js'), /given/);
  assert.deepEqual(JSON.parse(read('manifest.json')).initial, [
    'libs/modules/egret/egret.js',
    'libs/modules/egret/egret.web.js',
    'js/egret7-classic.js',
    'libs/modules/assetsmanager/assetsmanager.js',
    'libs/glide/bin/glide.js'
  ]);
  for (const [version, runs] of [
    ['5.0.15', false],
    ['5.1.0', true],
    ['5.4.1', true],
    ['5.5.0', false],
    ['4.1.0', false]
  ])
    assert.equal(supportedRelease(version), runs, version);
});

test('a published web build is ported without its sources', async t => {
  const { options, root, read, record } = workshop(t);
  fs.rmSync(root, { recursive: true });
  const write = (key, text) => {
    fs.mkdirSync(path.dirname(path.join(root, key)), { recursive: true });
    fs.writeFileSync(path.join(root, key), text);
  };
  const initial = ['js/egret.min_1a2b3c4d.js', 'js/egret.web.min_5e6f7a8b.js', 'js/eui.min_9c0d1e2f.js'];
  write('index.html', page(start, loader));
  write('manifest.json', JSON.stringify({ initial, game: ['js/main.min_aabbccdd.js'] }));
  write(initial[0], 't.engineVersion="5.2.33"');
  for (const key of [...initial.slice(1), 'js/main.min_aabbccdd.js']) write(key, '/**/');
  const report = await portProject(options);
  assert.deepEqual(JSON.parse(read('manifest.json')), {
    initial: [...initial.slice(0, 2), 'js/egret7-classic.js', initial[2]],
    game: ['js/main.min_aabbccdd.js']
  });
  assert.deepEqual([report.mode, report.source.kind, report.source.engine], ['published', 'published', '5.2.33']);
  assert.deepEqual(changesSince(options.out, record()), { project: [], port: [] });
  write(initial[0], 't.engineVersion="5.0.15"');
  const stopped = async () => codes((await refused(portProject({ ...options, out: options.out + '-2' }))).problems);
  assert.deepEqual(await stopped(), ['PORT_ENGINE_UNSUPPORTED']);
  write('manifest.json', '{ "initial": [');
  assert.deepEqual(await stopped(), ['PORT_JSON']);
});

test('the other page of a project is named when it starts the game in another way', async t => {
  const other = start.replace('fixedWidth', 'showAll'),
    { options, read } = workshop(t, {
      'template/web/index.html': page(other, loader),
      'template/web/logo.svg': '<svg/>'
    });
  const report = await portProject(options),
    note = report.notes.find(({ code }) => code === 'PORT_PAGE_CHOICE');
  assert.match(note.message, /scale-mode: fixedWidth here, showAll there/);
  assert.match(note.message, /--page template\/web\/index\.html/);
  const chosen = await portProject({ ...options, out: options.out + '-2', page: 'template/web/index.html' });
  assert.equal(chosen.source.page, 'template/web/index.html');
  assert.equal(chosen.source.start['scale-mode'], 'showAll');
  assert.equal(fs.readFileSync(path.join(chosen.out, 'web/logo.svg'), 'utf8'), '<svg/>');
  assert.equal(read('index.html'), files['index.html']);
  // A release delivers the page that a classic release delivered.
  const release = await portProject({ ...options, out: options.out + '-3', release: true });
  assert.equal(release.source.page, 'template/web/index.html');
});

test('build steps that a port does not run are named, and the ones of the project template are not', t => {
  const config = more => `import * as path from 'path';
import { UglifyPlugin, CompilePlugin, ExmlPlugin, ManifestPlugin, ResSplitPlugin } from 'built-in';
import { WxgamePlugin } from './wxgame/wxgame';
import { CustomPlugin } from './myplugin';
import { SheetPlugin } from './sheets';
const config: ResourceManagerConfig = {
  buildConfig: (params) => ({ outputDir: 'bin-release', commands: [
    new CustomPlugin(), new CompilePlugin({ libraryType: "release" }), new ExmlPlugin('commonjs'), new WxgamePlugin(),
    // new EmitResConfigFilePlugin({ output: "resource/default.res.json" }),
    /* new OldPlugin(), */ ${more}
    new UglifyPlugin([{ sources: ["main.js"], target: "main.min.js" }]), new ManifestPlugin({ output: "manifest.json" })
  ] })
};
export = config;
`;
  const template = `/** An example. */
export class CustomPlugin implements plugins.Command {
    constructor() {
    }
    async onFile(file: plugins.File) {
        return file; // as it is
    }
    async onFinish(commandContext: plugins.CommandContext) {

    }
}
`;
  const { root, write } = workshop(t, { 'scripts/config.ts': config(''), 'scripts/myplugin.ts': template });
  assert.deepEqual(otherBuildSteps(root), []);
  write('scripts/config.ts', config('new ResSplitPlugin({ matchers: [] }), new SheetPlugin(),'));
  write(
    'scripts/sheets.ts',
    template.replace('return file;', 'file.path += "?1"; return file;').replace('Custom', 'Sheet')
  );
  assert.deepEqual(otherBuildSteps(root), ['ResSplitPlugin', 'SheetPlugin']);
  write('scripts/myplugin.ts', template.replace('return file;', 'return null;'));
  assert.deepEqual(otherBuildSteps(root), ['CustomPlugin', 'ResSplitPlugin', 'SheetPlugin']);
  write('scripts/config.ts', null);
  assert.deepEqual(otherBuildSteps(root), []);
});

test('a change of the project or of the port is told apart from the port as it was made', async t => {
  const { options, root, record, write } = workshop(t);
  await portProject(options);
  assert.deepEqual(changesSince(options.out, record()), { project: [], port: [] });
  write('src/Main.ts', 'class Main extends Base { lives = 3; }');
  write('resource/assets/more.png', 'more');
  write('resource/.DS_Store', 'not a file of the game');
  fs.writeFileSync(path.join(options.out, 'web/bin-debug/Main.js'), '// edited by hand');
  fs.rmSync(path.join(options.out, 'web/libs/modules/eui/eui.js'));
  assert.deepEqual(changesSince(options.out, record()), {
    project: ['src', 'resource'],
    port: ['libs/modules/eui/eui.js', 'bin-debug/Main.js']
  });
  // Without the project beside it there is nothing to compare the port with.
  fs.renameSync(root, root + '-elsewhere');
  assert.deepEqual(changesSince(options.out, record()).project, []);
});

test('the doctor says which commands can run and what the others need', async t => {
  const { dir, tool } = workshop(t),
    kept = {};
  for (const name of ['ESBUILD', 'PLAYWRIGHT', 'TYPESCRIPT', 'ENGINE', 'QR']) {
    const key = 'EGRET_MIGRATE_' + name;
    kept[key] = process.env[key];
    process.env[key] = path.join(dir, 'none');
  }
  t.after(() => {
    for (const [key, value] of Object.entries(kept))
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
  });
  const bare = await runDoctor({ cwd: dir });
  assert.equal(bare.status, 'incomplete');
  assert.deepEqual(bare.commands.compare, { ready: false, needs: ['playwright'] });
  assert.deepEqual(bare.commands.port.needs.slice(0, 2), ['engine', 'typescript']);
  process.env.EGRET_MIGRATE_ENGINE = tool('full.mjs', bundle);
  process.env.EGRET_MIGRATE_ESBUILD = tool('esbuild.mjs', bundler + 'export const version = "1.2.3";');
  const old = await runDoctor({ cwd: dir });
  assert.deepEqual(old.commands.port, { ready: false, needs: ['typescript'] });
  assert.equal(old.commands.convert.ready, true);
  assert.equal(old.status, 'ready');
  fs.mkdirSync(path.join(dir, 'typescript/lib'), { recursive: true });
  tool('typescript/package.json', JSON.stringify({ name: 'typescript', version: '7.0.2' }));
  process.env.EGRET_MIGRATE_TYPESCRIPT = tool('typescript/lib/typescript.js', '');
  const seven = await runDoctor({ cwd: dir });
  assert.equal(seven.tools.typescript.version, '7.0.2');
  assert.deepEqual(seven.commands.port.needs, ['typescript']);
  assert.ok(seven.recommendations.some(line => /TypeScript 5\..*Found 7\.0\.2\./s.test(line)));
  tool('typescript/package.json', JSON.stringify({ name: 'typescript', version: '5.8.3' }));
  const five = await runDoctor({ cwd: dir });
  assert.deepEqual(five.commands.port, { ready: true, needs: [] });
  assert.deepEqual(missingForPort(bundle), []);
  assert.deepEqual(missingForPort(bundle.replace('Mesh2D, ', '').replace('createBrowserGame', 'other')), [
    'createBrowserGame',
    'Mesh2D'
  ]);
});

/** Runs compiled scripts one after another, as a page does, and returns what they left. */
function run(scripts) {
  const context = vm.createContext({});
  vm.runInContext('var window = this;', context);
  for (const { key, text } of scripts) vm.runInContext(text, context, { filename: key });
  return code => vm.runInContext(code, context);
}

test('sources are compiled the way the classic compiler wrote them', compiles, async t => {
  const { options, read, record } = workshop(t, {
    'libs/modules/egret/egret.d.ts': 'declare const DEBUG: boolean; declare const RELEASE: boolean;',
    'src/Base.ts': `module shop {
  export interface Named { name: string }
  export interface Sold extends Named { price: number }
  export class Base implements Named { public name = 'base'; }
}`,
    'src/Main.ts': `class Main extends shop.Base implements shop.Sold {
  private _price = 3;
  public get price(): number { return this._price; }
  public set price(value: number) { this._price = value; }
  public static mode = DEBUG ? 'debug' : 'release';
  public late = { RELEASE };
}`
  });
  const report = await portProject({ ...options, typescript: compiler });
  assert.deepEqual([report.game.sources, report.game.target, report.game.order], [2, 'ES5', 'manifest']);
  const scripts = out =>
    JSON.parse(fs.readFileSync(path.join(out, 'web/manifest.json'), 'utf8')).game.map(key => ({
      key,
      text: fs.readFileSync(path.join(out, 'web', key), 'utf8')
    }));
  const look = run(scripts(options.out));
  assert.equal(look('Main.prototype.__class__'), 'Main');
  assert.equal(look('shop.Base.prototype.__class__'), 'shop.Base');
  assert.deepEqual(
    [...look('Main.prototype.__types__')],
    ['shop.Named', 'shop.Sold', 'Main', 'shop.Named', 'shop.Base']
  );
  // The skin parser lists the properties of a component with Object.keys.
  assert.ok(look('Object.keys(Main.prototype).indexOf("price")') >= 0);
  assert.equal(look('Main.mode + new Main().late.RELEASE'), 'debugfalse');
  assert.doesNotMatch(read('bin-debug/Main.js'), /\bDEBUG\b/);
  assert.equal(record().game.typeErrors, 0);
  const release = await portProject({ ...options, out: options.out + '-2', typescript: compiler, release: true });
  assert.equal(run(scripts(release.out))('Main.mode + new Main().late.RELEASE'), 'releasetrue');
});

test('sources load in the order of the last build, or in one that their classes allow', compiles, async t => {
  const { options, write } = workshop(t, {
    'src/A.ts': 'class A extends Z { }',
    'src/Z.ts': 'class Z { public static first = ZTable.rows; }',
    'src/ZTable.ts': 'class ZTable { public static rows = [1, 2]; }',
    'src/Base.ts': 'class Base { }',
    'src/Main.ts': 'class Main extends Base { public a = new A(); }',
    'manifest.json': { ...files['manifest.json'], game: ['Main', 'Base', 'A'].map(name => `bin-debug/${name}.js`) }
  });
  const report = await portProject({ ...options, typescript: compiler });
  assert.equal(report.game.order, 'dependencies');
  assert.ok(codes(report.notes).includes('PORT_MANIFEST_STALE'));
  const order = JSON.parse(fs.readFileSync(path.join(options.out, 'web/manifest.json'), 'utf8')).game,
    before = (one, other) => assert.ok(order.indexOf(`bin-debug/${one}.js`) < order.indexOf(`bin-debug/${other}.js`));
  before('Base', 'Main');
  before('Z', 'A');
  before('ZTable', 'Z');
  assert.equal(order.length, 5);
  // The last build listed every source, but a class has a new parent since.
  const all = ['Main', 'Base', 'ZTable', 'Z', 'A'].map(name => `bin-debug/${name}.js`);
  write('manifest.json', { ...files['manifest.json'], game: all });
  const again = await portProject({ ...options, out: options.out + '-1', typescript: compiler });
  assert.equal(again.game.order, 'dependencies');
  assert.equal(codes(again.notes).includes('PORT_MANIFEST_STALE'), false);
  const next = JSON.parse(fs.readFileSync(path.join(again.out, 'web/manifest.json'), 'utf8')).game;
  assert.deepEqual(next, [all[1], all[0], ...all.slice(2)]);

  write('src/Base.ts', 'class Base extends Main { }');
  write('src/Main.ts', 'class Main extends Base { }');
  write('src/ZTable.ts', 'export class ZTable { }');
  const { problems } = await refused(portProject({ ...options, out: options.out + '-2', typescript: compiler }));
  assert.deepEqual(codes(problems), ['PORT_SOURCE_CYCLE', 'PORT_SOURCE_MODULE']);
  assert.equal(problems.find(({ code }) => code === 'PORT_SOURCE_MODULE').path, 'src/ZTable.ts');
});
