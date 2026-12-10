// SPDX-License-Identifier: Apache-2.0
// `egret serve`, `build`, `export` and `doctor` hand their work to the scripts of this repository that already do it,
// and every command of `egret` gives one result object with --json. These cases hold the argument parsing, the shape of
// that object, the errors and exit codes, and which delegate each request reaches. The delegates are stand-ins that
// record their calls, so no build, bundle, browser or network runs here; the one exception is `serve`, which starts the
// real loopback example server on a free port and reads one page from it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { main } from '../../tools/egret.mjs';
import { loadCards, run } from '../../tools/egret-guide.mjs';
import {
  ENGINE_COMMANDS,
  EXPORT_TARGETS,
  build,
  doctor,
  engineContext,
  exportProject,
  parseEngineArgs,
  serve
} from '../../tools/egret-commands.mjs';
import { checkReport } from '../../tools/egret-check.mjs';
import { CODES, EXIT, RESULT_SCHEMA_VERSION, compactResult } from '../../tools/egret-result.mjs';
import { RELEASE_PACKAGES, releaseManifest } from '../../tools/pack-release.mjs';
import { agentKitFiles, vendorGame } from '../../tools/vendor-game.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const cards = loadCards();
const temporary = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'egret-engine-commands-')));
const relative = file => path.relative(ROOT, file).split(path.sep).join('/');

/** A folder of each kind `export` tells apart, under `root`. */
function folders(root) {
  const wing = path.join(root, 'wing-game'),
    native = path.join(root, 'native-game'),
    browser = path.join(root, 'browser-game'),
    esbuild = path.join(root, 'esbuild');
  for (const dir of [wing, native, browser, esbuild]) fs.mkdirSync(dir);
  fs.writeFileSync(path.join(wing, 'wing.project.json'), JSON.stringify({ id: 'lantern-run', title: 'Lantern Run' }));
  fs.writeFileSync(path.join(native, 'project.json'), JSON.stringify({ width: 160, height: 120, pages: [] }));
  // A portable project usually has a page as well; the native targets must still pick its project.json.
  fs.writeFileSync(path.join(native, 'index.html'), '<!doctype html>');
  fs.writeFileSync(path.join(browser, 'index.html'), '<!doctype html>');
  return { wing, native, browser, esbuild };
}

/** A context whose delegates record what they are asked and answer as `answers` says. */
function recording(cwd, answers = {}) {
  const calls = [];
  const context = engineContext({
    cwd,
    capture: true,
    spawnNode: async (script, args, options) => {
      calls.push({ script: relative(script), args, cwd: options.cwd, capture: options.capture });
      const answer = answers.spawn?.(relative(script), args) ?? { status: 0 };
      return { status: 0, signal: null, stdout: '', stderr: '', ...answer };
    },
    load: async file => {
      calls.push({ load: relative(file) });
      if (answers.load) return answers.load(relative(file));
      throw new Error('no stand-in for ' + relative(file));
    },
    requireModule: file => {
      calls.push({ require: file });
      return { version: '0.28.2', standIn: true };
    },
    resolvePackage: () => answers.resolved
  });
  return { calls, context };
}

/** The fields every result has, whatever the command. */
function assertShape(result, command, exitCode) {
  assert.equal(result.schemaVersion, RESULT_SCHEMA_VERSION);
  assert.equal(result.command, command);
  assert.equal(result.exitCode, exitCode);
  assert.equal(result.ok, exitCode === EXIT.OK);
  assert.ok(Array.isArray(result.outputs));
  assert.ok(Array.isArray(result.diagnostics));
  for (const item of result.diagnostics) {
    assert.ok(['error', 'warning', 'info'].includes(item.severity), JSON.stringify(item));
    assert.equal(typeof item.code, 'string');
    assert.equal(typeof item.message, 'string');
  }
  for (const item of result.outputs) {
    assert.ok(['file', 'folder', 'url'].includes(item.kind), JSON.stringify(item));
    assert.equal(typeof item.description, 'string');
  }
}

const codes = result => result.diagnostics.map(item => item.code);

// Break caught: a new command missing from the usage, a typo reaching a delegate, or --json printing anything but one
// result object.
test('ECL01 the usage names every command, and --json gives one result object for help and unknown commands', async () => {
  const help = await main(['help'], cards);
  assert.equal(help.code, 0);
  for (const command of ENGINE_COMMANDS) assert.match(help.text, new RegExp(`node tools/egret\\.mjs ${command}\\b`));
  for (const target of EXPORT_TARGETS) assert.ok(help.text.includes(target), target);
  assert.match(help.text, /--json/);
  assert.match(help.text, /0 .*1 .*2 .*3 /s);
  const unknown = await main(['draw', '--json'], cards);
  assert.equal(unknown.code, EXIT.USAGE);
  const parsed = JSON.parse(unknown.text);
  assertShape(parsed, 'draw', EXIT.USAGE);
  assert.deepEqual(codes(parsed), [CODES.USAGE]);
  const none = JSON.parse((await main(['--json'], cards)).text);
  assertShape(none, 'help', EXIT.USAGE);
});

// Break caught: an option taken for another, a value swallowed, a duplicate accepted, or a bad port reaching listen.
test('ECL02 the arguments of serve, build, export and doctor are parsed strictly', () => {
  assert.deepEqual(parseEngineArgs('serve', []).options, {});
  assert.deepEqual(parseEngineArgs('serve', ['--port', '0']).options, { port: 0 });
  assert.deepEqual(parseEngineArgs('doctor', ['--strict', '--preinstall']).options, { strict: true, preinstall: true });
  assert.deepEqual(
    parseEngineArgs('export', [
      'wechat',
      'game',
      '--out',
      'mini',
      '--appid',
      'wx123',
      '--no-minify',
      '--subpackage',
      'art=assets/art',
      '--subpackage',
      'music=assets/music'
    ]).options,
    {
      target: 'wechat',
      project: 'game',
      out: 'mini',
      appid: 'wx123',
      minify: false,
      subpackages: [
        { name: 'art', root: 'assets/art' },
        { name: 'music', root: 'assets/music' }
      ]
    }
  );
  assert.deepEqual(parseEngineArgs('export', ['ios', '--out', 'x', '--sourcemap', '--capability-report']).options, {
    target: 'ios',
    out: 'x',
    sourcemap: true,
    capabilityReport: true
  });
  for (const [command, argv, words] of [
    ['serve', ['--port'], /--port takes/],
    ['serve', ['--port', '70000'], /port/],
    ['serve', ['--port', '1', '--port', '2'], /once/],
    ['build', ['--fast'], /Unknown option --fast/],
    ['doctor', ['--verbose'], /Unknown option --verbose/],
    ['export', ['--out'], /--out takes/],
    ['export', ['android', '--out', '--json'], /--out takes/],
    ['export', ['wechat', '--subpackage', 'art'], /name=folder/],
    ['export', ['web', 'a', 'b', '--out', 'x'], /one project folder/]
  ])
    assert.match(parseEngineArgs(command, argv).error ?? '', words, `${command} ${argv.join(' ')}`);
});

// Break caught: export run without its target, its output, a real folder, or onto a path that exists.
test('ECL03 export refuses a missing or unknown target, a missing --out, a missing folder and an existing output', async () => {
  const root = temporary();
  try {
    const { browser } = folders(root);
    const { calls, context } = recording(root);
    const cases = [
      [{ out: 'x' }, /Name the target: web, wechat, douyin, android, ios or harmonyos/],
      [{ target: 'steam', out: 'x' }, /not a target/],
      [{ target: 'wechat', project: browser }, /--out/],
      [{ target: 'wechat', project: path.join(root, 'nowhere'), out: 'x' }, /There is no folder/],
      [{ target: 'wechat', project: browser, out: browser }, /must not exist yet/]
    ];
    for (const [options, words] of cases) {
      const result = await exportProject(options, context);
      assertShape(result, 'export', EXIT.USAGE);
      assert.deepEqual(codes(result), [CODES.USAGE], JSON.stringify(options));
      assert.match(result.diagnostics[0].message, words);
    }
    const json = JSON.parse((await main(['export', '--json'], cards)).text);
    assertShape(json, 'export', EXIT.USAGE);
    assert.equal(calls.length, 0, 'no delegate is reached');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// Break caught: a native target bundled by another script, given other arguments, or reporting success for an output it
// did not write; a delegate's failure reported as success.
test('ECL04 android, ios and harmonyos export a portable native project through their RSDK scripts', async () => {
  const root = temporary();
  try {
    const { native, esbuild } = folders(root);
    const expected = {
      android: [
        'runtime-sdk/android/player/export-project.mjs',
        out => ['--project', native, '--esbuild', esbuild, '--out', out]
      ],
      ios: ['runtime-sdk/ios/prepare.mjs', out => ['--esbuild', esbuild, '--project', native, '--out', out]],
      harmonyos: ['runtime-sdk/harmonyos/prepare.mjs', out => ['--esbuild', esbuild, '--project', native, '--out', out]]
    };
    for (const [target, [script, args]] of Object.entries(expected)) {
      const out = path.join(root, target + '-out');
      const { calls, context } = recording(root, {
        spawn: () => {
          fs.mkdirSync(out);
          return { status: 0 };
        }
      });
      const result = await exportProject(
        { target, project: 'native-game', out: target + '-out', esbuild: 'esbuild', sourcemap: true },
        context
      );
      assertShape(result, 'export', EXIT.OK);
      assert.equal(result.target, target);
      assert.deepEqual(calls, [{ script, args: [...args(out), '--sourcemap'], cwd: ROOT, capture: true }]);
      assert.deepEqual(result.delegate, { script, args: [...args(out), '--sourcemap'] });
      assert.deepEqual(
        result.outputs.map(item => [item.kind, item.path]),
        [['folder', out]]
      );
      assert.ok(codes(result).includes(CODES.NEXT_STEP), target);
    }
    // A delegate that fails, or that succeeds without writing its output, is a failure with the reason it gave.
    const failing = recording(root, { spawn: () => ({ status: 1, stderr: 'Prepare requires esbuild 0.28.2.\n' }) });
    const failed = await exportProject(
      { target: 'ios', project: native, out: path.join(root, 'ios-failed'), esbuild },
      failing.context
    );
    assertShape(failed, 'export', EXIT.FAILED);
    assert.deepEqual(codes(failed), [CODES.DELEGATE_FAILED]);
    assert.match(failed.diagnostics[0].message, /runtime-sdk\/ios\/prepare\.mjs exited with 1/);
    assert.match(failed.details.stderr, /esbuild 0\.28\.2/);
    const silent = recording(root);
    const empty = await exportProject(
      { target: 'android', project: native, out: path.join(root, 'android-empty'), esbuild },
      silent.context
    );
    assertShape(empty, 'export', EXIT.FAILED);
    assert.match(empty.diagnostics[0].message, /wrote nothing/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// Break caught: the WeChat exporter given other options than named, or a package over WeChat's limits reported as done.
test('ECL05 wechat exports a browser game through tools/wechat/export-wechat.mjs with the options named', async () => {
  const root = temporary();
  try {
    const { browser, esbuild } = folders(root);
    let given;
    const report = over => ({
      out: path.join(root, 'mini'),
      totalBytes: 10,
      mainPackageBytes: 10,
      withinMainPackage: !over,
      withinTotal: !over,
      refused: ['notes.docx'],
      webp: ['hero.webp'],
      transcoded: [],
      warnings: ['a bundler warning']
    });
    let over = false;
    const { calls, context } = recording(root, {
      load: file => {
        assert.equal(file, 'tools/wechat/export-wechat.mjs');
        return {
          exportWechat: async options => {
            given = options;
            fs.mkdirSync(options.out);
            return report(over);
          }
        };
      }
    });
    const result = await exportProject(
      {
        target: 'wechat',
        project: browser,
        out: path.join(root, 'mini'),
        esbuild,
        appid: 'wx123',
        orientation: 'landscape',
        minify: false,
        subpackages: [{ name: 'art', root: 'assets' }]
      },
      context
    );
    assertShape(result, 'export', EXIT.OK);
    assert.deepEqual(calls.slice(0, 2), [{ require: esbuild }, { load: 'tools/wechat/export-wechat.mjs' }]);
    assert.equal(given.esbuild.standIn, true);
    assert.equal(given.gameDir, browser);
    assert.equal(given.out, path.join(root, 'mini'));
    assert.equal(given.appid, 'wx123');
    assert.equal(given.orientation, 'landscape');
    assert.equal(given.minify, false);
    assert.deepEqual(given.subpackages, [{ name: 'art', root: 'assets' }]);
    assert.deepEqual(result.delegate, { module: 'tools/wechat/export-wechat.mjs', function: 'exportWechat' });
    assert.equal(result.details.totalBytes, 10);
    for (const code of [CODES.WECHAT_WEBP, CODES.WECHAT_REFUSED, CODES.DELEGATE_WARNING, CODES.NEXT_STEP])
      assert.ok(codes(result).includes(code), code);
    over = true;
    const big = await exportProject(
      { target: 'wechat', project: browser, out: path.join(root, 'mini-big'), esbuild },
      context
    );
    assertShape(big, 'export', EXIT.FAILED);
    assert.ok(codes(big).includes(CODES.WECHAT_TOTAL));
    assert.ok(codes(big).includes(CODES.WECHAT_MAIN_PACKAGE));
    // Options of another route are refused before anything runs.
    const before = calls.length;
    const wrong = await exportProject(
      { target: 'wechat', project: browser, out: path.join(root, 'x'), esbuild, sourcemap: true },
      context
    );
    assertShape(wrong, 'export', EXIT.USAGE);
    assert.match(wrong.diagnostics[0].message, /--sourcemap does not apply/);
    assert.equal(calls.length, before);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// Break caught: a Wing project exported without the engine its game runs on, or to another platform than asked.
test('ECL06 web, wechat and douyin export a Wing project through Wing/server/exporter.mjs', async () => {
  const root = temporary();
  try {
    const { wing } = folders(root);
    const engineDir = path.join(root, 'engine-7.1.0');
    const asked = [];
    const { context } = recording(root, {
      load: file => {
        if (file === 'Wing/server/engine-versions.mjs')
          return { projectEngineDir: dir => (asked.push(dir), engineDir) };
        assert.equal(file, 'Wing/server/exporter.mjs');
        return {
          exportPlayableHtml: async options => (asked.push(options), '<!doctype html><title>Lantern Run</title>'),
          exportWechatMiniGameZip: options => (asked.push(options), Buffer.from('PK zip of ' + options.platform))
        };
      }
    });
    const sdkPath = path.join(ROOT, 'Wing', 'public', 'runtime', 'wing-sdk.mjs');
    const web = await exportProject({ target: 'web', project: wing, out: path.join(root, 'web') }, context);
    assertShape(web, 'export', EXIT.OK);
    assert.deepEqual(asked.splice(0), [wing, { projectDir: wing, vendorDir: engineDir, sdkPath }]);
    assert.deepEqual(
      web.outputs.map(item => [item.kind, item.path]),
      [['file', path.join(root, 'web', 'lantern-run-playable.html')]]
    );
    assert.match(fs.readFileSync(web.outputs[0].path, 'utf8'), /Lantern Run/);
    for (const platform of ['wechat', 'douyin']) {
      const result = await exportProject({ target: platform, project: wing, out: path.join(root, platform) }, context);
      assertShape(result, 'export', EXIT.OK);
      assert.deepEqual(asked.splice(0), [wing, { projectDir: wing, vendorDir: engineDir, sdkPath, platform }]);
      const file = path.join(root, platform, `lantern-run-${platform}-minigame.zip`);
      assert.deepEqual(
        result.outputs.map(item => item.path),
        [file]
      );
      assert.equal(fs.readFileSync(file, 'utf8'), 'PK zip of ' + platform);
      assert.deepEqual(result.delegate, { module: 'Wing/server/exporter.mjs', function: 'exportWechatMiniGameZip' });
    }
    // An option of another route does not apply to a Wing project, whose release.json holds its ids.
    const refused = await exportProject(
      { target: 'wechat', project: wing, out: path.join(root, 'w2'), appid: 'wx1' },
      context
    );
    assertShape(refused, 'export', EXIT.USAGE);
    assert.match(refused.diagnostics[0].message, /--appid does not apply to wechat export of an Egret Wing project/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// Break caught: a target with no exporter for a folder answered by another exporter, by an invented one, or by a usage
// error that hides that nothing here implements it.
test('ECL07 a target with no exporter for the folder is "not available", with the reason, in text and in --json', async () => {
  const root = temporary();
  try {
    const { wing, native, browser } = folders(root);
    const { calls, context } = recording(root);
    for (const [target, project, words] of [
      ['web', browser, /already the web build/],
      ['douyin', browser, /Douyin/],
      ['web', native, /web export takes an Egret Wing project/],
      ['android', browser, /android export takes a portable native \(RSDK\) project/],
      ['ios', wing, /ios export takes a portable native \(RSDK\) project/],
      ['harmonyos', wing, /Egret Wing project/],
      ['android', root, /no wing\.project\.json, project\.json or index\.html/]
    ]) {
      const result = await exportProject({ target, project, out: path.join(root, 'never') }, context);
      assertShape(result, 'export', EXIT.UNAVAILABLE);
      assert.deepEqual(codes(result), [CODES.UNAVAILABLE], `${target} ${project}`);
      assert.match(result.diagnostics[0].message, words);
    }
    assert.equal(calls.length, 0);
    assert.equal(fs.existsSync(path.join(root, 'never')), false);
    // A checkout without the delegate's file says so instead of failing on an import.
    const bare = temporary();
    try {
      const { native: elsewhere, esbuild } = folders(bare);
      const missing = await exportProject(
        { target: 'harmonyos', project: elsewhere, out: path.join(bare, 'h'), esbuild },
        engineContext({ root: bare, cwd: bare })
      );
      assertShape(missing, 'export', EXIT.UNAVAILABLE);
      assert.match(missing.diagnostics[0].message, /runtime-sdk\/harmonyos\/prepare\.mjs/);
    } finally {
      fs.rmSync(bare, { recursive: true, force: true });
    }
    // Serving or building a game folder has no implementation either.
    assertShape((await serve({ folder: browser }, context)).result, 'serve', EXIT.UNAVAILABLE);
    assertShape(await build({ folder: browser }, context), 'build', EXIT.UNAVAILABLE);
    const text = await main(['export', 'web', browser, '--out', path.join(root, 'never')], cards);
    assert.equal(text.code, EXIT.UNAVAILABLE);
    assert.match(text.text, /not available/);
    assert.match(text.text, /EGRET_CLI_UNAVAILABLE/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// Break caught: a missing bundler or Wing install surfacing as a stack trace or as success.
test('ECL08 a missing esbuild or Wing installation is a failed prerequisite with what to install', async () => {
  const root = temporary();
  try {
    const { wing, native } = folders(root);
    const { calls, context } = recording(root, {
      load: () => {
        throw Object.assign(new Error("Cannot find package 'fflate'"), { code: 'ERR_MODULE_NOT_FOUND' });
      }
    });
    const bundler = await exportProject({ target: 'android', project: native, out: path.join(root, 'a') }, context);
    assertShape(bundler, 'export', EXIT.FAILED);
    assert.deepEqual(codes(bundler), [CODES.PREREQUISITE]);
    assert.match(bundler.diagnostics[0].message, /esbuild@0\.28\.2/);
    const named = await exportProject(
      { target: 'android', project: native, out: path.join(root, 'a'), esbuild: path.join(root, 'nope') },
      context
    );
    assertShape(named, 'export', EXIT.USAGE);
    assert.match(named.diagnostics[0].message, /There is no esbuild at/);
    const wingless = await exportProject({ target: 'web', project: wing, out: path.join(root, 'w') }, context);
    assertShape(wingless, 'export', EXIT.FAILED);
    assert.deepEqual(codes(wingless), [CODES.PREREQUISITE]);
    assert.match(wingless.diagnostics[0].message, /npm ci --ignore-scripts/);
    assert.ok(!calls.some(call => call.script), 'no script ran');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// Break caught: build run elsewhere than the checkout, its failure lost, or doctor's failed checks hidden.
test('ECL09 build runs tools/build.mjs in the checkout, and doctor reports tools/doctor.mjs check by check', async () => {
  const root = temporary();
  try {
    let status = 0;
    const { calls, context } = recording(root, { spawn: () => ({ status, stderr: status ? 'error TS2322\n' : '' }) });
    const built = await build({}, context);
    assertShape(built, 'build', EXIT.OK);
    assert.deepEqual(calls, [{ script: 'tools/build.mjs', args: [], cwd: ROOT, capture: true }]);
    assert.deepEqual(built.delegate, { script: 'tools/build.mjs', args: [] });
    assert.ok(built.outputs.some(item => item.path === path.join(ROOT, 'packages', 'engine', 'dist')));
    status = 2;
    const broken = await build({}, context);
    assertShape(broken, 'build', EXIT.FAILED);
    assert.match(broken.details.stderr, /TS2322/);

    let asked;
    const checked = recording(root, {
      load: file => {
        assert.equal(file, 'tools/doctor.mjs');
        return {
          inspectEnvironment: (dir, options) => {
            asked = { dir, options };
            return {
              ok: false,
              mode: 'local-compatible',
              checks: [
                { name: 'node', ok: true, actual: '26.7.0', repair: null },
                { name: 'pnpm', ok: false, actual: 'missing', repair: 'Select pnpm 11.x.' }
              ]
            };
          }
        };
      }
    });
    const report = await doctor({ strict: true }, checked.context);
    assertShape(report, 'doctor', EXIT.FAILED);
    assert.deepEqual(asked, { dir: ROOT, options: { preinstall: false, strict: true } });
    assert.deepEqual(codes(report), [CODES.DOCTOR_CHECK]);
    assert.match(report.diagnostics[0].message, /pnpm: missing\. Select pnpm 11\.x\./);
    assert.equal(report.details.checks.length, 2);
    const text = await main(['doctor', '--preinstall'], cards, {
      engine: { load: checked.context.load }
    });
    assert.equal(text.code, EXIT.FAILED);
    assert.match(text.text, /^ok {6}node {2}26\.7\.0$/m);
    assert.match(text.text, /^failed {2}pnpm {2}missing {2}Select pnpm 11\.x\.$/m);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// Break caught: serve listening elsewhere than loopback, reporting a URL before it listens, or a busy port as success.
test('ECL10 serve starts the example server of tools/serve-example.mjs on 127.0.0.1 and reports its address', async () => {
  const started = await main(['serve', '--port', '0', '--json'], cards);
  try {
    assert.equal(started.code, EXIT.OK);
    const result = JSON.parse(started.text);
    assertShape(result, 'serve', EXIT.OK);
    assert.deepEqual(result.delegate, { module: 'tools/serve-example.mjs', function: 'createExampleServer' });
    const [url] = result.outputs;
    assert.equal(url.kind, 'url');
    assert.match(url.url, /^http:\/\/127\.0\.0\.1:\d+\/examples\/mobile\/index\.html$/);
    assert.equal(started.server.address().address, '127.0.0.1');
    const page = await fetch(url.url);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<html/i);
  } finally {
    await new Promise(resolve => started.server.close(resolve));
  }
  const busy = await serve(
    { port: 4173 },
    engineContext({
      load: async () => ({
        createExampleServer: () => {
          const server = new EventEmitter();
          server.listen = () => setImmediate(() => server.emit('error', new Error('listen EADDRINUSE: 4173')));
          return server;
        }
      })
    })
  );
  assertShape(busy.result, 'serve', EXIT.FAILED);
  assert.match(busy.result.diagnostics[0].message, /EADDRINUSE/);
  assert.equal(busy.server, undefined);
});

// Break caught: --json changing what a command does, or a command whose --json is not the shared result object.
test('ECL11 the earlier commands give the same answers and, with --json, the same result object', async () => {
  const question = ['save', 'data', 'private', 'window'];
  const plain = run(question, cards, { command: 'node tools/egret.mjs guide' });
  const asked = await main(['guide', ...question, '--json'], cards);
  const result = JSON.parse(asked.text);
  assertShape(result, 'guide', plain.code);
  assert.equal(result.text, plain.text);
  assert.deepEqual(await main(['guide', ...question], cards), plain);
  const explained = JSON.parse((await main(['explain', 'lower_case', '--json'], cards)).text);
  assertShape(explained, 'explain', EXIT.USAGE);
  assert.deepEqual(codes(explained), [CODES.USAGE]);
  const root = temporary();
  try {
    fs.mkdirSync(path.join(root, 'src'));
    fs.writeFileSync(path.join(root, 'src', 'main.mjs'), "import { plays } from '@egret/engine/play';\n");
    const checked = JSON.parse((await main(['check', root, '--json'], cards)).text);
    assertShape(checked, 'check', EXIT.FAILED);
    // Each finding is one diagnostic, with its rule as the code, and is given once: schema 2 has no `findings`.
    const report = JSON.parse(checkReport(root, ROOT, { json: true }).text);
    assert.deepEqual(
      checked.diagnostics,
      report.findings.map(item => ({
        severity: item.severity,
        code: item.rule,
        message: item.message,
        file: item.file,
        line: item.line,
        card: item.card
      }))
    );
    assert.equal(checked.diagnostics[0].code, 'unknown-name');
    for (const field of ['findings', 'files', 'engineImports']) assert.equal(checked[field], undefined, field);
    assert.deepEqual(checked.counts, { errors: 1, warnings: 0, files: report.files, engineImports: 1 });
    // The counts are the numbers of the line the command prints last, and are said once.
    assert.equal(checked.summary, undefined);
    assert.equal(
      (await main(['check', root], cards)).text.split('\n').at(-2),
      `1 errors and 0 warnings in ${checked.counts.files} files, 1 imports of the engine.`
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

/** A doctor report with one failed check, as tools/doctor.mjs gives it. */
const DOCTOR_REPORT = {
  ok: false,
  mode: 'local-compatible',
  checks: [
    { name: 'node', ok: true, actual: '26.7.0', repair: null },
    { name: 'pnpm', ok: false, actual: 'missing', repair: 'Select pnpm 11.x.' }
  ]
};

/**
 * A game folder with a page, and a stand-in for the browser run that writes the report `report` makes for its output
 * folder, as verify-game does, and exits with 0 for a pass and 1 otherwise.
 */
function verifyRun(report, { stderr = '' } = {}) {
  const root = temporary();
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html>');
  fs.writeFileSync(path.join(root, 'playwright.mjs'), '');
  const calls = [];
  const spawnSync = (node, args, options) => {
    calls.push({ args, options });
    const out = args[3];
    fs.mkdirSync(out);
    const written = report?.(out);
    if (written !== undefined) fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(written, null, 2));
    return { status: written?.pass ? 0 : 1, stderr: options.stdio === 'inherit' ? null : stderr };
  };
  const page = path.join(root, 'index.html');
  return { root, calls, spawnSync, args: [page, '--playwright', path.join(root, 'playwright.mjs')] };
}

/** A report of tools/verify-game.mjs in which reactsOrMoves and makesSound failed and the engine warned twice. */
const FAILED_REPORT = out => ({
  file: path.join(path.dirname(out), 'index.html'),
  pass: false,
  checks: {
    noErrors: { pass: true, errors: [], failedRequests: [] },
    drawsSomething: { pass: true, colors: 7, dominant: 0.8, note: 'colours are counted in steps of sixteen' },
    reactsOrMoves: { pass: false, changedAfterFirstInputs: 0, changedAtEnd: 0.001, changedMostDuringInput: 0 },
    makesSound: { pass: false, audioContexts: 1, soundsStarted: 0 }
  },
  consoleWarnings: [],
  engineWarnings: [
    { code: 'PLAY_MADE_EVERY_FRAME', message: 'game.text was called in update in each of the last 60 frames.' },
    { code: 'PLAY_MADE_EVERY_FRAME', message: 'game.text was called in update in each of the last 60 frames.' }
  ],
  pictures: Object.fromEntries(['1-start', '2-playing', '3-later'].map(name => [name, path.join(out, name + '.png')]))
});

// Break caught: a delegate's whole report or captured output printed without --detail, a detail asked for and left
// out, or a failed delegate's output, held nowhere else, dropped from the compact form.
test('ECL14 --json leaves details out and names them in omitted; --detail keeps them; a failed delegate keeps its output', async () => {
  const done = recording(ROOT, { load: () => ({ inspectEnvironment: () => DOCTOR_REPORT }) });
  const compact = JSON.parse((await main(['doctor', '--json'], cards, { engine: done.context })).text);
  assertShape(compact, 'doctor', EXIT.FAILED);
  assert.equal(compact.details, undefined);
  assert.deepEqual(compact.omitted, { fields: ['details'], flag: '--detail' });
  assert.deepEqual(codes(compact), [CODES.DOCTOR_CHECK]);
  const detailed = JSON.parse((await main(['doctor', '--json', '--detail'], cards, { engine: done.context })).text);
  assert.deepEqual(detailed.details, DOCTOR_REPORT);
  assert.equal(detailed.omitted, undefined);
  const { details, ...rest } = detailed;
  assert.deepEqual({ ...rest, omitted: compact.omitted }, compact);
  // Without --json, --detail changes nothing.
  assert.deepEqual(
    await main(['doctor', '--detail'], cards, { engine: done.context }),
    await main(['doctor'], cards, { engine: done.context })
  );
  const failed = recording(ROOT, { spawn: () => ({ status: 1, stderr: 'Error: TS2322 in packages/engine\n' }) });
  const built = JSON.parse((await main(['build', '--json'], cards, { engine: failed.context })).text);
  assertShape(built, 'build', EXIT.FAILED);
  assert.deepEqual(codes(built), [CODES.DELEGATE_FAILED]);
  assert.match(built.details.stderr, /TS2322/);
  assert.equal(built.omitted, undefined);
  assert.deepEqual(compactResult(built), built);
  assert.equal(RESULT_SCHEMA_VERSION, 2);
});

// Break caught: verify --json printing the report as its text and again as details, a diagnostic that is the first
// line of that JSON, failed checks without their reason, or the report and pictures missing from the outputs.
test('ECL15 verify --json gives the pass, each failed check with its first reason, the files and the counts, once', async () => {
  const run = verifyRun(FAILED_REPORT);
  try {
    const out = path.join(run.root, 'run');
    const printed = await main(['verify', ...run.args, '--out', out, '--json'], cards, run);
    assert.equal(printed.code, EXIT.FAILED);
    assert.deepEqual(run.calls[0].options.stdio, ['ignore', 'ignore', 'pipe'], 'what the run prints stays off stdout');
    const result = JSON.parse(printed.text);
    assertShape(result, 'verify', EXIT.FAILED);
    const report = FAILED_REPORT(out);
    assert.equal(result.summary, undefined);
    assert.deepEqual(result.diagnostics, [
      {
        severity: 'error',
        code: CODES.VERIFY_CHECK,
        message: 'reactsOrMoves: the picture changed by at most 0.1% under input; more than 0.4% counts',
        check: 'reactsOrMoves'
      },
      {
        severity: 'error',
        code: CODES.VERIFY_CHECK,
        message: 'makesSound: no sound started (1 audio contexts)',
        check: 'makesSound'
      }
    ]);
    assert.deepEqual(
      result.outputs.map(item => [item.kind, item.path]),
      [['file', path.join(out, 'report.json')], ...Object.values(report.pictures).map(file => ['file', file])]
    );
    assert.deepEqual(result.counts, { checks: 4, failed: 2, engineWarnings: 2 });
    assert.deepEqual(result.omitted, { fields: ['details'], flag: '--detail' });
    for (const field of ['details', 'text']) assert.equal(result[field], undefined, field);
    // The report is printed nowhere in the compact form: no check's own figures, no warning's message.
    assert.doesNotMatch(printed.text, /changedAtEnd|called in update/);

    const again = verifyRun(FAILED_REPORT, { stderr: 'a warning of the browser\n' });
    const detailedOut = path.join(again.root, 'run');
    const detailed = JSON.parse(
      (await main(['verify', ...again.args, '--out', detailedOut, '--json', '--detail'], cards, again)).text
    );
    assert.deepEqual(detailed.details, { report: FAILED_REPORT(detailedOut), stderr: 'a warning of the browser\n' });
    assert.equal(detailed.omitted, undefined);
    assert.equal(detailed.text, undefined);
    fs.rmSync(again.root, { recursive: true, force: true });

    // Without --json the browser run prints to the terminal as before, and the text ends with where the report is.
    const plain = verifyRun(FAILED_REPORT);
    const plainOut = path.join(plain.root, 'run');
    const text = await main(['verify', ...plain.args, '--out', plainOut], cards, plain);
    assert.equal(plain.calls[0].options.stdio, 'inherit');
    assert.deepEqual(text, {
      code: EXIT.FAILED,
      text: `The report (report.json) and the pictures are in ${plainOut}. engineWarnings lists what the engine warned of.\n`
    });
    fs.rmSync(plain.root, { recursive: true, force: true });
  } finally {
    fs.rmSync(run.root, { recursive: true, force: true });
  }
});

// Break caught: a passing run told as a failure, a run that wrote no report passing or losing why it ended, or the
// screens of --screens counted as checks.
test('ECL16 verify --json for a pass, for a run without a report and for --screens', async () => {
  const passed = verifyRun(out => ({
    ...FAILED_REPORT(out),
    pass: true,
    checks: { noErrors: { pass: true, errors: [], failedRequests: [] } },
    engineWarnings: []
  }));
  try {
    const out = path.join(passed.root, 'run');
    const result = JSON.parse((await main(['verify', ...passed.args, '--out', out, '--json'], cards, passed)).text);
    assertShape(result, 'verify', EXIT.OK);
    assert.equal(result.summary, undefined);
    assert.deepEqual(result.diagnostics, []);
    assert.deepEqual(result.counts, { checks: 1, failed: 0, engineWarnings: 0 });
  } finally {
    fs.rmSync(passed.root, { recursive: true, force: true });
  }
  const crashed = verifyRun(undefined, {
    stderr: 'node:internal\nError: browserType.launch: Executable does not exist\n    at verifyGame\n'
  });
  try {
    const out = path.join(crashed.root, 'run');
    const result = JSON.parse((await main(['verify', ...crashed.args, '--out', out, '--json'], cards, crashed)).text);
    assertShape(result, 'verify', EXIT.FAILED);
    assert.deepEqual(codes(result), [CODES.DELEGATE_FAILED]);
    assert.equal(
      result.diagnostics[0].message,
      'verify-game.mjs exited with 1 before it wrote report.json. Error: browserType.launch: Executable does not exist'
    );
    assert.match(result.details.stderr, /Executable does not exist/);
    assert.equal(result.omitted, undefined);
  } finally {
    fs.rmSync(crashed.root, { recursive: true, force: true });
  }
  const screens = verifyRun(out => ({
    profile: 'verify-screens/1',
    page: path.join(path.dirname(out), 'index.html'),
    pass: false,
    screens: [
      { name: 'phone-small', pass: true, findings: [], engineWarnings: [], picture: path.join(out, 'phone-small.png') },
      {
        name: 'phone-notch',
        pass: false,
        findings: [
          { check: 'fills', severity: 'warning', shown: 0.5 },
          { check: 'inSafeArea', severity: 'error', control: 'Jump' }
        ],
        engineWarnings: [{ code: 'PLAY_MADE_EVERY_FRAME', message: '' }],
        picture: path.join(out, 'phone-notch.png')
      }
    ]
  }));
  try {
    const out = path.join(screens.root, 'run');
    const args = [...screens.args, '--screens=phone-small,phone-notch', '--out', out, '--json'];
    const result = JSON.parse((await main(['verify', ...args], cards, screens)).text);
    assertShape(result, 'verify', EXIT.FAILED);
    assert.equal(result.summary, undefined);
    assert.deepEqual(result.diagnostics, [
      { severity: 'error', code: CODES.VERIFY_CHECK, message: 'phone-notch: inSafeArea Jump', screen: 'phone-notch' }
    ]);
    assert.deepEqual(result.counts, { screens: 2, failed: 1, engineWarnings: 1 });
    assert.deepEqual(
      result.outputs.map(item => path.basename(item.path)),
      ['report.json', 'phone-small.png', 'phone-notch.png']
    );
  } finally {
    fs.rmSync(screens.root, { recursive: true, force: true });
  }
});

// Break caught: the engine copy of a game failing to load the command, or offering checkout commands it cannot run.
test('ECL12 a game engine copy carries the result module and says serve, build, export and doctor need a checkout', () => {
  assert.ok(agentKitFiles().some(([from]) => from === 'tools/egret-result.mjs'));
  assert.ok(!agentKitFiles().some(([from]) => from === 'tools/egret-commands.mjs'));
  const game = temporary();
  try {
    vendorGame(game, ['@egret/engine']);
    const egret = (...args) =>
      spawnSync(process.execPath, ['vendor/egret.mjs', ...args], { cwd: game, encoding: 'utf8' });
    for (const command of ENGINE_COMMANDS) {
      const done = egret(command, '--json');
      assert.equal(done.status, EXIT.UNAVAILABLE, done.stderr);
      const result = JSON.parse(done.stdout);
      assertShape(result, command, EXIT.UNAVAILABLE);
      assert.deepEqual(codes(result), [CODES.CHECKOUT_REQUIRED]);
    }
    const guide = egret('guide', 'save', 'data', '--json');
    assert.equal(guide.status, 0, guide.stderr);
    assertShape(JSON.parse(guide.stdout), 'guide', EXIT.OK);
    const catalogRun = egret('help', '--json');
    assert.equal(catalogRun.status, EXIT.OK, catalogRun.stderr);
    const catalog = JSON.parse(catalogRun.stdout);
    assertShape(catalog, 'help', EXIT.OK);
    assert.deepEqual(catalog.tools, []);
    assert.equal(catalog.checkoutRequired, true);
    const routeRun = egret('help', '--project', '.', '--json');
    assert.equal(routeRun.status, EXIT.UNAVAILABLE, routeRun.stderr);
    const route = JSON.parse(routeRun.stdout);
    assertShape(route, 'help', EXIT.UNAVAILABLE);
    assert.deepEqual(codes(route), [CODES.CHECKOUT_REQUIRED]);
    const textRun = egret('help');
    assert.equal(textRun.status, EXIT.OK, textRun.stderr);
    assert.match(textRun.stdout, /serve, build, export and doctor run from an engine checkout/);
  } finally {
    fs.rmSync(game, { recursive: true, force: true });
  }
});

// Break caught: an npm bin link that runs nothing (a symlinked entry failing its own main-module test), a bin added to
// a published package, or a published manifest gaining a bin.
test('ECL13 the private repository manifest installs `egret` as a bin; the published packages are unchanged', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(manifest.private, true);
  assert.deepEqual(manifest.bin, { egret: './tools/egret.mjs' });
  assert.equal(manifest.scripts.egret, 'node tools/egret.mjs');
  assert.match(fs.readFileSync(path.join(ROOT, 'tools', 'egret.mjs'), 'utf8'), /^#!\/usr\/bin\/env node\n/);
  const names = new Set();
  const published = RELEASE_PACKAGES.map(name => {
    const source = JSON.parse(fs.readFileSync(path.join(ROOT, 'packages', name, 'package.json'), 'utf8'));
    names.add(source.name);
    return source;
  });
  for (const source of published) {
    assert.equal(source.bin, undefined, source.name);
    assert.equal(releaseManifest(source, '7.2.0', null, names).bin, undefined, source.name);
  }
  // npm and pnpm link a bin as a symbolic link to the file. On Windows, where a symbolic link to a file needs a
  // privilege, they link the package folder as a junction and write a .cmd shim that runs node on the file through it.
  // The command must run through either.
  const dir = temporary();
  const junction = path.join(dir, 'package');
  try {
    let entry;
    if (process.platform === 'win32') {
      fs.symlinkSync(path.resolve(ROOT), junction, 'junction');
      entry = path.join(junction, 'tools', 'egret.mjs');
    } else {
      entry = path.join(dir, 'egret');
      fs.symlinkSync(path.join(ROOT, 'tools', 'egret.mjs'), entry);
    }
    const ran = spawnSync(process.execPath, [entry, 'export', '--json'], { cwd: dir, encoding: 'utf8' });
    assert.equal(ran.status, EXIT.USAGE, ran.stderr);
    assertShape(JSON.parse(ran.stdout), 'export', EXIT.USAGE);
  } finally {
    // The junction goes first, on its own, so that nothing under it, the checkout, is removed.
    if (fs.lstatSync(junction, { throwIfNoEntry: false })?.isSymbolicLink()) fs.unlinkSync(junction);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
