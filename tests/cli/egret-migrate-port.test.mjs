// SPDX-License-Identifier: Apache-2.0
// `egret-migrate port` on small projects written for these tests. The classic modules here are stand-ins that no test runs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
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
const bundles = {
  skip:
    !(compiler && process.env.EGRET_MIGRATE_ESBUILD) &&
    'Set EGRET_MIGRATE_TYPESCRIPT and EGRET_MIGRATE_ESBUILD to installed packages.'
};
const sha = data => createHash('sha256').update(data).digest('hex');

const bundle = `/*! Egret engine 7.5.0, browser build */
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
const noted = ({ notes }, code) => notes.find(note => note.code === code);
/** A link to a folder, of the kind that Windows lets everybody make. */
const link = (to, file) => fs.symlinkSync(to, file, 'junction');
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
  assert.deepEqual([engine.version, engine.sha256, renderer.backend], ['7.5.0', sha(bundle), 'webgl2']);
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
  const { options, dir, root, tool } = workshop(t);
  // While the bundler works on one library, the next one goes away.
  const next = JSON.stringify(path.join(root, 'libs/glide/bin/glide.js'));
  const broken = tool(
    'broken.mjs',
    `import fs from 'node:fs';\n` + bundler.replace("({ code: '/*small*/' + code })", `fs.rmSync(${next}) ?? { code }`)
  );
  await assert.rejects(portProject({ ...options, esbuild: broken, release: true }), { code: 'ENOENT' });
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

test('a library that is named like the script of a release keeps a file of its own', async t => {
  const { options, read } = workshop(t, {
    'egretProperties.json': { ...files['egretProperties.json'], modules: [{ name: 'egret' }, { name: 'eui' }] },
    'manifest.json': { ...files['manifest.json'], initial: [...files['manifest.json'].initial, 'libs/pay/main.js'] },
    'libs/pay/main.js': '// pay'
  });
  await portProject({ ...options, release: true });
  assert.equal(read('js/main-2.min.js'), '/*small*/// pay');
  assert.equal(read('js/main.min.js'), '/*small*/// Base, compiled\n;\n// Main, compiled');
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
  const { options, root, dir } = workshop(t);
  fs.mkdirSync(options.out);
  assert.deepEqual(codes((await refused(portProject(options))).problems), ['PORT_OUTPUT']);
  const inside = await refused(portProject({ ...options, out: path.join(root, 'bin-release/seven') }));
  assert.deepEqual(codes(inside.problems), ['PORT_OUTPUT']);
  assert.equal(fs.existsSync(path.join(root, 'bin-release')), false);
  link(root, path.join(dir, 'alias'));
  const through = await refused(portProject({ ...options, out: path.join(dir, 'alias/seven') }));
  assert.deepEqual(codes(through.problems), ['PORT_OUTPUT']);
  const nothing = await refused(portProject({ ...options, out: options.out + '-2', source: path.join(root, 'src') }));
  assert.deepEqual(codes(nothing.problems), ['PORT_SOURCE']);
});

test('links in a project are followed, and nothing reaches the project through them', async t => {
  const { options, root, dir, read, record } = workshop(t),
    at = key => path.join(root, key),
    art = path.join(dir, 'art');
  fs.renameSync(at('resource'), art);
  link(art, at('resource'));
  link(root, at('resource/around'));
  link(at('resource/itself'), at('resource/itself'));
  for (const key of ['libs/gone', 'resource/assets/gone']) link(path.join(dir, 'gone'), at(key));
  const linked = path.join(dir, 'linked.png');
  fs.writeFileSync(linked, 'png');
  try {
    fs.symlinkSync(linked, at('resource/assets/linked.png'));
  } catch (error) {
    // Windows lets only some people link a file.
    if (error.code !== 'EPERM') throw error;
    fs.copyFileSync(linked, at('resource/assets/linked.png'));
  }
  const before = inputHashes(root, 'project'),
    report = await portProject({ ...options, release: true });
  assert.deepEqual(inputHashes(root, 'project'), before);
  const resource = path.join(options.out, 'web/resource');
  assert.ok(fs.lstatSync(resource).isDirectory());
  assert.deepEqual(fs.readdirSync(resource).sort(), ['assets', 'default.res.json', 'default.thm.json', 'eui_skins']);
  assert.equal(read('resource/assets/dot.png'), files['resource/assets/dot.png']);
  assert.equal(read('resource/assets/linked.png'), 'png');
  assert.ok(fs.lstatSync(path.join(resource, 'assets/linked.png')).isFile());
  // A release writes the text of the skins into the theme: into its own copy, which is no link.
  assert.equal(JSON.parse(read('resource/default.thm.json')).exmls.length, 2);
  assert.equal(
    noted(report, 'PORT_LINKS_LEFT').message,
    'These links were not copied: resource/around leads back to a folder that holds it; ' +
      'resource/assets/gone leads to no file; resource/itself leads to no file. ' +
      'If the game needs one, restore what it leads to.'
  );
  assert.deepEqual(changesSince(options.out, record()), { project: [], port: [] });

  fs.renameSync(art, art + '-2');
  const without = await portProject({ ...options, out: options.out + '-2' });
  assert.match(noted(without, 'PORT_LINKS_LEFT').message, /: resource leads to no file\./);
});

test('a theme outside the project is named, and nothing is written beside the page', async t => {
  const settings = files['egretProperties.json'],
    themes = ['../shared.thm.json', 'resource/default.thm.json'],
    { options, dir, read } = workshop(t, {
      'egretProperties.json': { ...settings, eui: { ...settings.eui, themes } }
    });
  fs.writeFileSync(path.join(dir, 'shared.thm.json'), JSON.stringify(files[themes[1]]));
  const report = await portProject({ ...options, release: true });
  assert.equal(noted(report, 'PORT_THEME').path, themes[0]);
  assert.deepEqual(fs.readdirSync(options.out).sort(), ['port.json', 'web']);
  assert.equal(JSON.parse(read(themes[1])).exmls.length, 2);
});

test('files that are read-only in the project are written again, and other people can open the port', async t => {
  const { options, root, dir, read } = workshop(t),
    locked = ['resource/default.thm.json', 'libs/modules/egret/egret.min.js', 'template/web/index.html'];
  const setMode = mode => locked.forEach(key => fs.chmodSync(path.join(root, key), mode));
  setMode(0o444);
  try {
    await portProject({ ...options, release: true });
  } finally {
    setMode(0o644);
  }
  assert.equal(JSON.parse(read('resource/default.thm.json')).exmls.length, 2);
  fs.writeFileSync(path.join(options.out, 'web/js/egret.min.js'), 'edited later');
  fs.mkdirSync(path.join(dir, 'other'));
  const mode = name => fs.statSync(path.join(dir, name)).mode & 0o777;
  assert.equal(mode('ported'), mode('other'));
});

test('files that the page itself takes from libs are delivered, and the ones that are gone are named', async t => {
  const own = `<link rel="stylesheet" href="./css/page.css">
<script src="./libs/sdk/pay.js?v=3"></script>
<script src='libs/sdk/gone.js'></script>
<script>document.write('<img src="' + logo + '">'); logo.src = 'later';</script>
`;
  const modules = files['manifest.json'].initial;
  const { options, read, write } = workshop(t, {
    'index.html': page(start, own + loader),
    'css/page.css': 'body {}',
    'libs/sdk/pay.js': '// pay',
    'libs/sdk/share.js': '// share',
    'template/web/index.html': page(start, listed(['libs/sdk/pay.js', 'libs/sdk/share.js']) + loader),
    'template/web/libs/sdk/pay.js': '// pay, as published',
    // The code loads one file itself, and names another that is not there.
    'bin-debug/Main.js': "RES.getResByUrl('./libs/maths/solve.wasm?v=2'); load('libs/maths/none.wasm');",
    'libs/maths/solve.wasm': 'wasm',
    'libs/maths/README': 'about it'
  });
  const report = await portProject(options),
    gone = ({ notes }) => notes.filter(({ code }) => code === 'PORT_PAGE_FILE').map(note => note.path);
  assert.equal(read('libs/sdk/pay.js'), '// pay');
  assert.equal(read('css/page.css'), 'body {}');
  assert.deepEqual(gone(report), ['libs/sdk/gone.js']);
  assert.deepEqual(fs.readdirSync(path.join(report.out, 'web/libs/maths')), ['solve.wasm']);
  // The folder of the page comes first, as in a published build, and the project fills in what it lacks.
  const published = await portProject({ ...options, out: options.out + '-2', release: true }),
    sdk = path.join(published.out, 'web/libs/sdk');
  assert.equal(fs.readFileSync(path.join(sdk, 'pay.js'), 'utf8'), '// pay, as published');
  assert.equal(fs.readFileSync(path.join(sdk, 'share.js'), 'utf8'), '// share');
  assert.deepEqual(gone(published), []);
  // The tags of the modules lead to their smaller scripts, so the modules are not delivered a second time.
  write('index.html', page(start, own + listed([...modules, 'bin-debug/Base.js', 'bin-debug/Main.js'])));
  const lists = await portProject({ ...options, out: options.out + '-3', release: true, page: 'index.html' });
  assert.deepEqual(fs.readdirSync(path.join(lists.out, 'web/libs')).sort(), ['maths', 'sdk']);
});

test('a library that the last build listed is missing, and one that it did not list is unused', async t => {
  const settings = files['egretProperties.json'],
    { initial, game } = files['manifest.json'],
    more = [{ name: 'Extra', path: './libs/extra' }, { name: 'socket' }],
    elsewhere = 'https://cdn.example.com/extra.min.js';
  const { options, read, write } = workshop(t, {
    'egretProperties.json': { ...settings, modules: [...settings.modules, ...more] },
    // The page gets this one from elsewhere, so the project needs no file for it.
    'manifest.json': { initial: [...initial, elsewhere], game }
  });
  const report = await portProject(options);
  assert.deepEqual(
    report.notes.filter(({ code }) => code === 'PORT_MODULE_UNUSED').map(note => note.path),
    ['./libs/extra', 'libs/modules/socket']
  );
  assert.equal(JSON.parse(read('manifest.json')).initial.at(-1), elsewhere);
  write('manifest.json', {
    initial: [...initial, 'libs/extra/bin/extra.min.js', 'libs/modules/socket/socket.js?v=2'],
    game
  });
  const { problems, notes } = await refused(portProject({ ...options, out: options.out + '-2' }));
  assert.deepEqual(codes(problems), ['PORT_LIBRARY_MISSING', 'PORT_MODULES_MISSING']);
  assert.deepEqual(problems.find(({ code }) => code === 'PORT_MODULES_MISSING').modules, ['socket']);
  assert.equal(codes(notes).includes('PORT_MODULE_UNUSED'), false);
});

test('what a page has commented out is not part of it', async t => {
  const engine = files['manifest.json'].initial.slice(0, 2),
    old = `<!-- ${listed([...engine, 'libs/old/old.js', 'bin-debug/Main.js'])} -->\n`;
  const { options, read, write } = workshop(t, { 'index.html': page(start, old + loader) });
  const report = await portProject(options);
  assert.equal(JSON.parse(read('manifest.json')).initial[2], 'js/egret7-classic.js');
  assert.equal(read('index.html'), page(start, old + loader));
  assert.equal(codes(report.notes).includes('PORT_PAGE_FILE'), false);
  // A page that lists its scripts keeps the comment as it is. Inside a script the same characters are code.
  const live = [...files['manifest.json'].initial, 'bin-debug/Base.js', 'bin-debug/Main.js'];
  write('index.html', page(start, `${old}<script>var open = '<!--';</script>\n${listed(live)}`));
  const lists = await portProject({ ...options, out: options.out + '-2' }),
    text = fs.readFileSync(lists.open, 'utf8');
  assert.ok(text.includes(old));
  assert.deepEqual(
    [...text.replace(old, '').matchAll(/src="([^"]+)"/g)].map(([, src]) => src),
    [...engine, 'js/egret7-classic.js', ...live.slice(2)]
  );
});

test('a release keeps the language level of its scripts', async t => {
  const { options, read, tool } = workshop(t, {
    'libs/modules/eui/eui.js': 'class Eui {}',
    'libs/glide/bin/glide.js': 'not a script'
  });
  const picky = `export const transform = async (code, { minify, target }) => {
  if (code.startsWith('not')) throw Object.assign(new Error('Failed'), { errors: [{ text: 'Expected ";"' }] });
  if (target === 'es5' && code.startsWith('class')) throw new Error('Not supported yet');
  return { code: [minify ? 'everything' : 'names', target, code].join('|') };
};
`;
  const esbuild = tool('picky.mjs', bundler.replace(/export const transform.*/s, picky)),
    report = await portProject({ ...options, esbuild, release: true });
  assert.equal(read('js/main.min.js'), 'everything|es5|// Base, compiled\n;\n// Main, compiled');
  // A library that is newer than the game stays as new as it is.
  assert.equal(read('js/eui.min.js'), 'names|esnext|class Eui {}');
  assert.equal(read('js/glide.min.js'), 'not a script');
  const { path: key, message } = noted(report, 'PORT_NOT_MINIFIED');
  assert.equal(key, 'js/glide.min.js');
  assert.match(message, /Expected ";"$/);
});

test('modules come from a given release, and a loader that later releases dropped has its successor', async t => {
  const old = 'egret.Capabilities.engineVersion = "5.0.14";',
    { options, root, tool, dir, read } = workshop(t, {
      'egretProperties.json': {
        ...files['egretProperties.json'],
        engineVersion: '5.0.14',
        // Some projects write down that a module is the engine's own.
        modules: [
          { name: 'egret', path: '${EGRET_DEFAULT}' },
          { name: 'res', path: '${EGRET_APP_DATA}/5.0.14' },
          { name: 'glide', path: './libs/glide' }
        ]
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
  fs.chmodSync(path.join(root, 'manifest.json'), 0o444);
  const report = await portProject(options);
  fs.chmodSync(path.join(root, 'manifest.json'), 0o644);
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
    { options, read, root, write } = workshop(t, {
      'template/web/index.html': page(other, loader),
      'template/web/logo.svg': '<svg/>'
    });
  const report = await portProject(options),
    note = noted(report, 'PORT_PAGE_CHOICE');
  assert.match(note.message, /scale-mode: fixedWidth here, showAll there/);
  assert.match(note.message, /--page template\/web\/index\.html to use it\.$/);
  const chosen = await portProject({ ...options, out: options.out + '-2', page: 'template/web/index.html' });
  assert.equal(chosen.source.page, 'template/web/index.html');
  assert.equal(chosen.source.start['scale-mode'], 'showAll');
  assert.equal(fs.readFileSync(path.join(chosen.out, 'web/logo.svg'), 'utf8'), '<svg/>');
  // However a shell writes the page, it is the same one.
  const spellings = [
    'template\\web\\index.html',
    './template/../template/web/index.html',
    path.join(root, chosen.source.page)
  ];
  for (const [index, spelling] of spellings.entries()) {
    const same = await portProject({ ...options, out: `${options.out}-page-${index}`, page: spelling });
    assert.equal(same.source.page, 'template/web/index.html', spelling);
    assert.deepEqual(same.notes, chosen.notes);
  }
  for (const elsewhere of ['../index.html', path.join(root, '../index.html'), 'template/web/other.html']) {
    const { problems } = await refused(portProject({ ...options, out: options.out + '-none', page: elsewhere }));
    assert.deepEqual(codes(problems), ['PORT_PAGE'], elsewhere);
  }
  assert.equal(read('index.html'), files['index.html']);
  // A release delivers the page that a classic release delivered.
  const release = await portProject({ ...options, out: options.out + '-3', release: true });
  assert.equal(release.source.page, 'template/web/index.html');
  // What a game moves by the frame depends on the frame rate, so a different one is worth a word.
  write('template/web/index.html', page(start + ' data-frame-rate="60"', loader));
  const faster = noted(await portProject({ ...options, out: options.out + '-4' }), 'PORT_PAGE_CHOICE');
  assert.match(
    faster.message,
    /frame-rate: none here, 60 there.* faster or slower .* which page the live game uses\.$/
  );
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
  write('resource/assets/.svn/entries', '1');
  await portProject(options);
  assert.deepEqual(fs.readdirSync(path.join(options.out, 'web/resource/assets')), ['dot.png']);
  // What version control keeps in a folder changes without the game.
  write('resource/assets/.svn/entries', '2');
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
  // The guide asks for playwright-core, which starts the Chrome or Edge of the computer.
  delete process.env.EGRET_MIGRATE_PLAYWRIGHT;
  fs.mkdirSync(path.join(dir, 'node_modules/playwright-core'), { recursive: true });
  tool('node_modules/playwright-core/package.json', JSON.stringify({ name: 'playwright-core', main: 'index.js' }));
  tool('node_modules/playwright-core/index.js', '');
  assert.deepEqual((await runDoctor({ cwd: dir })).commands.compare, { ready: true, needs: [] });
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

/** The scripts of the game in a port, in the order manifest.json gives. */
const gameScripts = out =>
  JSON.parse(fs.readFileSync(path.join(out, 'web/manifest.json'), 'utf8')).game.map(key => ({
    key,
    text: fs.readFileSync(path.join(out, 'web', key), 'utf8')
  }));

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
  const look = run(gameScripts(options.out));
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
  assert.equal(run(gameScripts(release.out))('Main.mode + new Main().late.RELEASE'), 'releasetrue');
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

test('a class that has lost its name counts as an error, and the other sources keep their order', compiles, async t => {
  const { options } = workshop(t, {
    'src/Main.ts': 'class Main extends Base { }',
    'src/Base.ts': 'class Base { }',
    'src/Torn.ts': 'var torn = 1;\nclass { }',
    'manifest.json': { ...files['manifest.json'], game: ['bin-debug/Main.js'] }
  });
  const { game } = await portProject({ ...options, typescript: compiler });
  assert.equal(game.typeErrors, 1);
  const order = JSON.parse(fs.readFileSync(path.join(options.out, 'web/manifest.json'), 'utf8')).game;
  assert.ok(order.indexOf('bin-debug/Base.js') < order.indexOf('bin-debug/Main.js'));
});

test('sources outside the project and JavaScript sources are compiled along', compiles, async t => {
  const { options, dir, record, write } = workshop(t, {
    'tsconfig.json': `{
  // The code that several games share lies beside them.
  "compilerOptions": { "target": "es5", "allowJs": true },
  "include": ["src", "libs", "../shared/**/*"]
}`,
    'src/Main.ts': 'class Main extends SharedPanel { public rows = Table.rows; }',
    'src/Base.ts': 'class Base { public static first = Table.rows[0]; }',
    'src/Table.js': 'var Table = { rows: [1, 2, 3] };',
    'src/outside/shared/Root.ts': 'class InnerRoot { }',
    'index.html': page(start, listed(['libs/sdk/pay.js']) + loader),
    'libs/sdk/pay.js': 'var pay = 1;'
  });
  const shared = (key, code) => {
    fs.mkdirSync(path.dirname(path.join(dir, 'shared', key)), { recursive: true });
    fs.writeFileSync(path.join(dir, 'shared', key), code);
  };
  shared('ui/SharedPanel.ts', 'class SharedPanel extends SharedRoot { }');
  shared('Root.ts', 'class SharedRoot { public shared = true; }');
  const report = await portProject({ ...options, typescript: compiler }),
    order = out => gameScripts(out).map(({ key }) => key.slice('bin-debug/'.length, -'.js'.length));
  // Not the modules and not what the page loads itself, though tsconfig.json includes libs.
  assert.deepEqual(order(options.out).sort(), [
    'Base',
    'Main',
    'Table',
    'outside/shared/Root',
    'outside/shared/Root-2',
    'outside/shared/ui/SharedPanel'
  ]);
  assert.equal(report.game.sources, 6);
  const look = run(gameScripts(options.out));
  assert.equal(look('new Main().shared && new InnerRoot() && Base.first + new Main().rows.length'), 4);

  // The classic compiler named scripts below the folder that all of the sources share.
  const built = ['shared/Root', 'shared/ui/SharedPanel', 'game/src/outside/shared/Root'];
  write('manifest.json', {
    ...files['manifest.json'],
    game: [...built, 'game/src/Table', 'game/src/Main', 'game/src/Base'].map(name => `bin-debug/${name}.js`)
  });
  const again = await portProject({ ...options, out: options.out + '-2', typescript: compiler });
  assert.equal(again.game.order, 'manifest');
  assert.deepEqual(order(again.out), [
    'outside/shared/Root-2',
    'outside/shared/ui/SharedPanel',
    'outside/shared/Root',
    'Table',
    'Main',
    'Base'
  ]);

  // An edit of the shared code makes a port of this project old as well.
  const since = () => changesSince(options.out, record()).project;
  assert.deepEqual(since(), []);
  shared('Root.ts', 'class SharedRoot { public shared = false; }');
  assert.deepEqual(since(), ['../shared']);
});

test('a class of the game counts, not the type of a browser with the same name', compiles, async t => {
  const { options } = workshop(t, {
    'manifest.json': null,
    'index.html': page(start, listed([...files['manifest.json'].initial, 'bin-debug/Main.js'])),
    'src/AFade.ts': 'class AFade extends Animation { }',
    'src/AMark.ts': 'class AMark extends Highlight.Mark { }',
    'src/ANames.ts': 'var firstName = name + Highlight.count;',
    'src/Highlight.ts': 'module Highlight { export class Mark { } export var count = 7; }',
    'src/Main.ts': 'class Main extends Base { }',
    'src/ZAnimation.ts': 'class Animation { public static lock = Lock.first; public label = "own"; }',
    'src/ZLock.ts': 'class Lock { public static all = [5]; static get first() { return ZRows[0] + Lock.all[0]; } }',
    'src/ZName.ts': 'var name = "own";',
    'src/ZRows.ts': 'const ZRows = [1];'
  });
  const { game, out } = await portProject({ ...options, typescript: compiler });
  assert.equal(game.order, 'dependencies');
  const keys = [...fs.readFileSync(path.join(out, 'web/index.html'), 'utf8').matchAll(/src="(bin-debug\/[^"]+)"/g)];
  const look = run(keys.map(([, key]) => ({ key, text: fs.readFileSync(path.join(out, 'web', key), 'utf8') })));
  assert.equal(
    look('new AFade().label + Animation.lock + firstName + (new AMark() instanceof Highlight.Mark)'),
    'own6own7true'
  );
});

test('the first type errors are in the record, without the folders of this computer', compiles, async t => {
  const { options, dir, record } = workshop(t, {
    'src/Base.ts': `/// <reference path="../libs/gone.d.ts" />
/// <reference path="../../elsewhere/gone.d.ts" />
class Base { }`,
    'src/Main.ts': `class Main extends Base {
  public size = (<string | number>'text').length;
${Array.from({ length: 24 }, (_, n) => `  public field${n}: number = 'text';`).join('\n')}
}`
  });
  const report = await portProject({ ...options, typescript: compiler }),
    { typeErrors, firstTypeErrors } = record().game;
  assert.deepEqual([typeErrors, firstTypeErrors.length], [27, 20]);
  const none = "Property 'length' does not exist on type";
  assert.deepEqual(firstTypeErrors.slice(0, 4), [
    "src/Base.ts:1 TS6053: File 'libs/gone.d.ts' not found.",
    "src/Base.ts:2 TS6053: File 'gone.d.ts' not found.",
    `src/Main.ts:2 TS2339: ${none} 'string | number'. ${none} 'number'.`,
    "src/Main.ts:3 TS2322: Type 'string' is not assignable to type 'number'."
  ]);
  assert.equal(JSON.stringify(record()).includes(path.basename(dir)), false);
  // The command prints the number; the list is for whoever looks into it.
  assert.deepEqual([report.game.typeErrors, 'firstTypeErrors' in report.game], [27, false]);
});

test('a minified release holds no syntax that its target lacks', bundles, async t => {
  const require = createRequire(import.meta.url),
    ts = require(compiler);
  /** Syntax newer than ES2019 in a script, or newer than ES5 where that is asked. */
  function newer(text, es5) {
    const found = new Set();
    (function visit(node) {
      if (node.kind === ts.SyntaxKind.QuestionQuestionToken) found.add('??');
      if (node.kind === ts.SyntaxKind.QuestionDotToken) found.add('?.');
      if (ts.isCatchClause(node) && !node.variableDeclaration) found.add('catch {');
      if (es5 && (ts.isTemplateLiteral(node) || ts.isArrowFunction(node) || ts.isShorthandPropertyAssignment(node)))
        found.add(ts.SyntaxKind[node.kind]);
      ts.forEachChild(node, visit);
    })(ts.createSourceFile('script.js', text, ts.ScriptTarget.Latest, true));
    return [...found].sort();
  }
  const body = `(one, other) {
  try { one.run(); } catch (error) { return { one: one, text: 'a\\nb\\nc\\nd' }; }
  return [one != null ? one : other, one != null ? one.deep : undefined];
}`;
  const code = `var pick = function ${body};`;
  // What the bundler does when nobody tells it the target.
  const { code: loose } = await require(process.env.EGRET_MIGRATE_ESBUILD).transform(code, { minify: true });
  assert.deepEqual(newer(loose), ['?.', '??', 'catch {']);
  const { options, write } = workshop(t, {
    'libs/modules/eui/eui.js': code,
    'libs/glide/bin/glide.js': `class Glide { go${body} }`,
    'src/Main.ts': `class Main extends Base { public pick${body} }`
  });
  const port = async (name, es5) => {
    const { out, notes } = await portProject({
      ...options,
      out: options.out + name,
      esbuild: process.env.EGRET_MIGRATE_ESBUILD,
      typescript: compiler,
      release: true
    });
    assert.equal(codes(notes).includes('PORT_NOT_MINIFIED'), false);
    const script = key => fs.readFileSync(path.join(out, 'web/js', key), 'utf8');
    assert.deepEqual(newer(script('eui.min.js'), true), []);
    // This library is written in ES2015: it stays that new and gets no newer.
    assert.deepEqual(newer(script('glide.min.js')), []);
    assert.match(script('glide.min.js'), /^class Glide\{go\(/);
    assert.deepEqual(newer(script('main.min.js'), es5), []);
    return script('main.min.js');
  };
  assert.doesNotMatch(await port('', true), /\bclass\b/);
  write('tsconfig.json', { compilerOptions: { target: 'es2015' }, include: ['src'] });
  assert.match(await port('-2', false), /\bclass Main extends Base\b/);
});
