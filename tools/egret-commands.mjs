// SPDX-License-Identifier: Apache-2.0
// `egret serve`, `build`, `export` and `doctor`: the commands that run from an engine checkout. Each one hands its work
// to the script of this repository that already does it and returns a result object of tools/egret-result.mjs:
//
//   serve    tools/serve-example.mjs   createExampleServer, listening on 127.0.0.1 only
//   build    tools/build.mjs           the workspace packages, as `pnpm build` builds them
//   doctor   tools/doctor.mjs          inspectEnvironment, the toolchain and installation of this checkout
//   export   EXPORT_ROUTES             by target and by the kind of folder:
//              an Egret Wing project         web, wechat, douyin   Wing/server/exporter.mjs
//              a browser game folder         wechat                tools/wechat/export-wechat.mjs
//              a portable native project     android               runtime-sdk/android/player/export-project.mjs
//                                            ios                   runtime-sdk/ios/prepare.mjs
//                                            harmonyos             runtime-sdk/harmonyos/prepare.mjs
//
// Nothing here bundles, packages or builds a game itself. A request that no script of this repository implements, such
// as a Douyin package of a plain browser game, is "not available" (exit code 3) with the reason, and is never answered
// by another exporter. tools/egret.mjs parses the command line (runEngineCommand) and prints the result; the Wing MCP
// server calls serve's siblings build, exportProject and doctor directly (Wing/server/mcp-server.mjs). Every delegate
// is reached through the context, so tests give stand-ins that record their calls (engineContext).
//
// This file is not part of the engine copy of a game (tools/vendor-game.mjs): the scripts it hands work to live only in
// a checkout. tools/egret.mjs imports it only there.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CODES, EXIT, commandResult, diagnostic, resultText } from './egret-result.mjs';

/** The checkout this file belongs to. */
export const ROOT = fileURLToPath(new URL('..', import.meta.url));
/** The commands of this file, in the order the usage lists them. */
export const ENGINE_COMMANDS = Object.freeze(['serve', 'build', 'export', 'doctor']);
/** The targets of `export`. */
export const EXPORT_TARGETS = Object.freeze(['web', 'wechat', 'douyin', 'android', 'ios', 'harmonyos']);
/** The port `serve` listens on unless named, as `pnpm example:browser` does. */
export const DEFAULT_PORT = 4173;
/** `serve` listens on the loopback address only: tools/serve-example.mjs is not meant for a network. */
export const SERVE_HOST = '127.0.0.1';
/** The packages tools/build.mjs builds, each into its dist/ folder. */
const BUILT_PACKAGES = ['contracts', 'runtime', 'engine', 'project', 'spine'];
/** How much of a delegate's output a captured run keeps: the end, where its errors are. */
const OUTPUT_TAIL = 16 * 1024;

/** The kinds of folder `export` tells apart, each by the file that marks it, in the order they are looked for. */
export const PROJECT_KINDS = Object.freeze({
  wing: { marker: 'wing.project.json', name: 'an Egret Wing project' },
  native: { marker: 'project.json', name: 'a portable native (RSDK) project' },
  browser: { marker: 'index.html', name: 'a browser game folder' }
});

const NATIVE_OPTIONS = ['esbuild', 'sourcemap', 'capabilityReport'];
const WECHAT_OPTIONS = ['esbuild', 'entry', 'appid', 'orientation', 'name', 'minify', 'subpackages', 'playwright'];
const WING_EXPORTER = 'Wing/server/exporter.mjs';

/**
 * Which delegate exports each target from each kind of folder, and which options it takes. A kind a target does not
 * list has no exporter here for that target.
 */
export const EXPORT_ROUTES = Object.freeze({
  web: {
    wing: { module: WING_EXPORTER, function: 'exportPlayableHtml', options: [] }
  },
  wechat: {
    wing: { module: WING_EXPORTER, function: 'exportWechatMiniGameZip', platform: 'wechat', options: [] },
    browser: { module: 'tools/wechat/export-wechat.mjs', function: 'exportWechat', options: WECHAT_OPTIONS }
  },
  douyin: {
    wing: { module: WING_EXPORTER, function: 'exportWechatMiniGameZip', platform: 'douyin', options: [] }
  },
  android: { native: { script: 'runtime-sdk/android/player/export-project.mjs', options: NATIVE_OPTIONS } },
  ios: { native: { script: 'runtime-sdk/ios/prepare.mjs', options: NATIVE_OPTIONS } },
  harmonyos: { native: { script: 'runtime-sdk/harmonyos/prepare.mjs', options: NATIVE_OPTIONS } }
});

/** Why a target has no exporter for a kind of folder, where more than the general sentence helps. */
const UNAVAILABLE_REASONS = {
  'web/browser':
    'A browser game folder is already the web build: host its files as they are (guide card ship-web-page). This repository has no web exporter for it; `egret export web` packs an Egret Wing project into one playable HTML file.',
  'douyin/browser':
    'This repository has no Douyin exporter for a browser game folder; only an Egret Wing project exports to Douyin (Wing/server/exporter.mjs). `egret export wechat` packages a browser game for WeChat.'
};

/** What to do with each export, after it is written. */
const NEXT_STEPS = {
  'web/wing': 'Open the file in a browser, or host it as one file.',
  'wechat/wing': 'Unzip it and open the folder in WeChat DevTools.',
  'douyin/wing': 'Unzip it and open the folder in Douyin DevTools.',
  'wechat/browser':
    'Check it with node tools/wechat/check-minigame.mjs <Playwright index.mjs> <folder> <picture.png>, then open the folder in WeChat DevTools (knowledge-base/en/docs/wechat-minigame.md).',
  'android/native':
    "Copy the folder into an Android app's src/main/assets/game, or make a whole app from the project with runtime-sdk/android/player/create-app.mjs (knowledge-base/en/docs/android-project-player.md).",
  'ios/native':
    'On a Mac with Xcode: bash runtime-sdk/ios/build.sh simulator <new build folder> <folder>, or device for a phone (runtime-sdk/ios/README.md).',
  'harmonyos/native':
    'Open the folder in DevEco Studio, or run hvigorw assembleHap in it, with the vendor SDK and your signing (runtime-sdk/harmonyos/README.md).'
};

/** What each export writes. */
const OUTPUT_DESCRIPTIONS = {
  'web/wing': 'one HTML file that holds the game, its engine and its assets',
  'wechat/wing': 'a WeChat mini game project, zipped',
  'douyin/wing': 'a Douyin mini game project, zipped',
  'wechat/browser': 'the WeChat mini game project that WeChat DevTools opens',
  'android/native': "the game folder the Android project player reads from an app's assets",
  'ios/native': 'the prepared scene that runtime-sdk/ios/build.sh builds an Xcode project from',
  'harmonyos/native': 'a HarmonyOS Stage project for DevEco Studio'
};

/** The option each key of an export comes from, for messages. */
const FLAG_OF = {
  esbuild: '--esbuild',
  entry: '--entry',
  appid: '--appid',
  orientation: '--orientation',
  name: '--name',
  minify: '--no-minify',
  subpackages: '--subpackage',
  playwright: '--playwright',
  sourcemap: '--sourcemap',
  capabilityReport: '--capability-report'
};

/** The options of each command: those that stand alone, and those that take a value. */
const FLAGS = {
  serve: [],
  build: [],
  doctor: ['--preinstall', '--strict'],
  export: ['--no-minify', '--sourcemap', '--capability-report']
};
const VALUES = {
  serve: ['--port'],
  build: [],
  doctor: [],
  export: ['--out', '--esbuild', '--entry', '--appid', '--orientation', '--name', '--subpackage', '--playwright']
};
const KEY_OF = {
  '--port': 'port',
  '--preinstall': 'preinstall',
  '--strict': 'strict',
  '--no-minify': 'minify',
  '--sourcemap': 'sourcemap',
  '--capability-report': 'capabilityReport',
  '--out': 'out',
  '--esbuild': 'esbuild',
  '--entry': 'entry',
  '--appid': 'appid',
  '--orientation': 'orientation',
  '--name': 'name',
  '--subpackage': 'subpackages',
  '--playwright': 'playwright'
};

/** Runs a Node script and resolves with its exit status and, when captured, the end of what it printed. */
export function spawnNode(script, args, { cwd, capture }) {
  return new Promise(resolve => {
    const kept = { stdout: '', stderr: '' };
    let child;
    try {
      child = spawn(process.execPath, [script, ...args], {
        cwd,
        stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
        windowsHide: true
      });
    } catch (error) {
      resolve({ status: null, signal: null, error, ...kept });
      return;
    }
    for (const stream of ['stdout', 'stderr'])
      child[stream]?.setEncoding('utf8').on('data', chunk => {
        kept[stream] = (kept[stream] + chunk).slice(-OUTPUT_TAIL);
      });
    child.on('error', error => resolve({ status: null, signal: null, error, ...kept }));
    child.on('close', (status, signal) => resolve({ status, signal, ...kept }));
  });
}

/** The folder of an installed package as Node finds it from one of `fromDirs`, or undefined. */
function resolvePackage(name, fromDirs) {
  for (const dir of fromDirs)
    try {
      return path.dirname(createRequire(path.join(dir, 'package.json')).resolve(name + '/package.json'));
    } catch {}
  return undefined;
}

/**
 * What the commands reach the checkout and their delegates through. `capture` keeps a delegate's output out of this
 * process's own (the CLI with --json and the MCP server, whose stdout is the protocol); without it, a script prints as
 * it runs. Tests replace `spawnNode`, `load`, `requireModule` and `resolvePackage` with stand-ins.
 */
export function engineContext(overrides = {}) {
  return {
    root: ROOT,
    cwd: process.cwd(),
    capture: true,
    spawnNode,
    load: file => import(pathToFileURL(file).href),
    requireModule: file => createRequire(import.meta.url)(file),
    resolvePackage,
    ...overrides
  };
}

/**
 * The options of `command` from its arguments (without --json, which tools/egret.mjs takes), or `{ error }`. A
 * positional folder of serve, build or doctor is kept as `folder`, for the command to say it has no such use.
 */
export function parseEngineArgs(command, argv) {
  if (!ENGINE_COMMANDS.includes(command)) return { error: `Unknown command ${command}.` };
  const options = {},
    positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    const key = KEY_OF[arg];
    if (FLAGS[command].includes(arg)) {
      if (key in options) return { error: `Give ${arg} only once.` };
      options[key] = arg !== '--no-minify';
    } else if (VALUES[command].includes(arg)) {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) return { error: `${arg} takes a value.` };
      i++;
      if (arg === '--subpackage') {
        const at = value.indexOf('=');
        if (at <= 0 || at === value.length - 1) return { error: '--subpackage takes name=folder.' };
        (options.subpackages ??= []).push({ name: value.slice(0, at), root: value.slice(at + 1) });
      } else if (key in options) return { error: `Give ${arg} only once.` };
      else if (arg === '--port') {
        if (!/^\d{1,5}$/.test(value) || Number(value) > 65535) return { error: '--port takes a port from 0 to 65535.' };
        options.port = Number(value);
      } else options[key] = value;
    } else return { error: `Unknown option ${arg} for ${command}.` };
  }
  if (command === 'export') {
    if (positional.length > 2) return { error: 'Name the target and at most one project folder.' };
    if (positional[0] !== undefined) options.target = positional[0];
    if (positional[1] !== undefined) options.project = positional[1];
  } else if (positional.length > 1) return { error: `${command} takes no more than one folder.` };
  else if (positional.length === 1) options.folder = positional[0];
  return { options };
}

const failure = (command, exitCode, code, message, fields = {}) =>
  commandResult(command, {
    exitCode,
    summary:
      exitCode === EXIT.UNAVAILABLE
        ? `egret ${[command, fields.target].filter(Boolean).join(' ')} is not available for this request.`
        : exitCode === EXIT.USAGE
          ? `egret ${command}: the command line is not complete.`
          : `egret ${[command, fields.target].filter(Boolean).join(' ')} failed.`,
    diagnostics: [diagnostic('error', code, message)],
    ...fields
  });
const usage = (command, message, fields) => failure(command, EXIT.USAGE, CODES.USAGE, message, fields);
const unavailable = (command, message, fields) =>
  failure(command, EXIT.UNAVAILABLE, CODES.UNAVAILABLE, message, fields);
const prerequisite = (command, message, fields) => failure(command, EXIT.FAILED, CODES.PREREQUISITE, message, fields);

/** The end of a captured run, for `details`; nothing when the output went to the terminal. */
function captured(ran) {
  return ran.stdout || ran.stderr ? { stdout: ran.stdout ?? '', stderr: ran.stderr ?? '' } : undefined;
}

/**
 * The line of a script's stderr that says why it failed: the first error line (a thrown error, or one of esbuild's),
 * else the last line that is neither a stack frame nor Node's version.
 */
export function failureReason(stderr) {
  const lines = String(stderr ?? '')
    .split('\n')
    .map(line => line.trim())
    .filter(line => line !== '' && !/^at /.test(line) && !/^Node\.js v\d/.test(line));
  return lines.find(line => /^(?:[A-Za-z]*Error\b|✘ \[ERROR\])/.test(line)) ?? lines.at(-1);
}

/** The result of a script that did not exit with 0, with the reason it wrote to stderr. */
function scriptFailed(command, delegate, ran, fields = {}) {
  const why = ran.error
    ? `could not start: ${ran.error.message}`
    : ran.signal
      ? `was stopped by ${ran.signal}`
      : `exited with ${ran.status}`;
  const last = failureReason(ran.stderr);
  return failure(command, EXIT.FAILED, CODES.DELEGATE_FAILED, `${delegate.script} ${why}.${last ? ' ' + last : ''}`, {
    ...fields,
    delegate,
    details: { status: ran.status, signal: ran.signal, stdout: ran.stdout ?? '', stderr: ran.stderr ?? '' }
  });
}

/** The result of a module delegate that threw. */
const moduleFailed = (command, delegate, error, fields = {}) =>
  failure(
    command,
    EXIT.FAILED,
    CODES.DELEGATE_FAILED,
    `${delegate.module} ${delegate.function} failed: ${error.message}`,
    {
      ...fields,
      delegate
    }
  );

/** "Not available" for a delegate this checkout does not hold. */
const missingDelegate = (command, file, fields) =>
  unavailable(command, `This checkout has no ${file}, which ${command} hands its work to.`, fields);

/**
 * `egret serve`: tools/serve-example.mjs's server of this checkout's examples, listening on 127.0.0.1 at `port` (0 for
 * any free port). Resolves with the result and, once it listens, the server, which the caller closes.
 */
export async function serve(options = {}, context = engineContext()) {
  if (options.folder !== undefined)
    return {
      result: unavailable(
        'serve',
        `Serving a game folder is not available: egret serve serves this checkout's examples through tools/serve-example.mjs. Serve ${options.folder} with any static file server.`
      )
    };
  const port = options.port ?? DEFAULT_PORT;
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    return { result: usage('serve', '--port takes a port from 0 to 65535.') };
  const module = 'tools/serve-example.mjs';
  const file = path.join(context.root, module);
  if (!fs.existsSync(file)) return { result: missingDelegate('serve', module) };
  if (!fs.existsSync(path.join(context.root, 'packages', 'engine', 'dist', 'index.js')))
    return {
      result: prerequisite(
        'serve',
        'The engine of this checkout is not built: run pnpm setup:dev, or egret build, first.'
      )
    };
  const delegate = { module, function: 'createExampleServer' };
  let server;
  try {
    const { createExampleServer } = await context.load(file);
    server = createExampleServer(context.root);
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, SERVE_HOST, () => {
        server.off('error', reject);
        resolve();
      });
    });
  } catch (error) {
    return {
      result: failure(
        'serve',
        EXIT.FAILED,
        CODES.DELEGATE_FAILED,
        `${module} could not listen on ${SERVE_HOST}:${port}: ${error.message}`,
        { delegate }
      )
    };
  }
  const listening = server.address().port;
  const url = `http://${SERVE_HOST}:${listening}/examples/mobile/index.html`;
  return {
    result: commandResult('serve', {
      summary: `Serving this checkout's examples at ${url} (Ctrl+C to stop).`,
      outputs: [{ kind: 'url', url, description: "the examples' first page; every example is under the same address" }],
      delegate,
      details: { host: SERVE_HOST, port: listening }
    }),
    server
  };
}

/** `egret build`: tools/build.mjs, which checks the generated project format and builds every workspace package. */
export async function build(options = {}, context = engineContext()) {
  if (options.folder !== undefined)
    return unavailable(
      'build',
      `Building a game folder is not available: egret build builds this checkout's engine packages through tools/build.mjs. A game made with egret new loads its engine copy (vendor/) as it is, without a build step.`
    );
  const script = 'tools/build.mjs';
  const file = path.join(context.root, script);
  if (!fs.existsSync(file)) return missingDelegate('build', script);
  const delegate = { script, args: [] };
  const ran = await context.spawnNode(file, [], { cwd: context.root, capture: context.capture });
  if (ran.status !== 0) return scriptFailed('build', delegate, ran);
  const outputs = BUILT_PACKAGES.filter(name => fs.existsSync(path.join(context.root, 'packages', name, 'dist'))).map(
    name => ({
      kind: 'folder',
      path: path.join(context.root, 'packages', name, 'dist'),
      description: `the built @egret/${name} package`
    })
  );
  return commandResult('build', {
    summary: 'Built the engine packages of this checkout.',
    outputs,
    delegate,
    ...(captured(ran) ? { details: captured(ran) } : {})
  });
}

/** `egret doctor`: tools/doctor.mjs's inspection of this checkout's toolchain and installation, check by check. */
export async function doctor(options = {}, context = engineContext()) {
  if (options.folder !== undefined)
    return unavailable(
      'doctor',
      `Checking a game folder is not available: egret doctor checks this checkout's toolchain through tools/doctor.mjs. egret check reads a game's files for common mistakes.`
    );
  const module = 'tools/doctor.mjs';
  const file = path.join(context.root, module);
  if (!fs.existsSync(file)) return missingDelegate('doctor', module);
  const delegate = { module, function: 'inspectEnvironment' };
  let report;
  try {
    const { inspectEnvironment } = await context.load(file);
    report = inspectEnvironment(context.root, {
      preinstall: options.preinstall === true,
      ...(options.strict === undefined ? {} : { strict: options.strict })
    });
  } catch (error) {
    return moduleFailed('doctor', delegate, error);
  }
  const failed = report.checks.filter(check => !check.ok);
  return commandResult('doctor', {
    exitCode: report.ok ? EXIT.OK : EXIT.FAILED,
    summary: report.ok
      ? `Every check passed (${report.checks.length}, ${report.mode}).`
      : `${failed.length} of ${report.checks.length} checks failed (${report.mode}).`,
    diagnostics: failed.map(check =>
      diagnostic('error', CODES.DOCTOR_CHECK, `${check.name}: ${check.actual ?? 'missing'}. ${check.repair}`, {
        check: check.name
      })
    ),
    delegate,
    details: report
  });
}

const isDirectory = dir => fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory() === true;

/** The kind of the first marker the folder holds, in the order PROJECT_KINDS lists them, or undefined. */
function folderKind(project, kinds = Object.keys(PROJECT_KINDS)) {
  return kinds.find(kind => fs.existsSync(path.join(project, PROJECT_KINDS[kind].marker)));
}

/** The esbuild a bundling exporter is given: the one named, or the one the project or this checkout can import. */
function findEsbuild(options, project, context, fields) {
  if (options.esbuild !== undefined) {
    const named = path.resolve(context.cwd, options.esbuild);
    return fs.existsSync(named)
      ? { path: named }
      : { error: usage('export', `There is no esbuild at ${named}.`, fields) };
  }
  const found = context.resolvePackage('esbuild', [project, context.root]);
  if (found) return { path: found };
  return {
    error: prerequisite(
      'export',
      `esbuild is not installed where ${project} or this checkout can find it. Install the version the exporter asks for outside the checkout, such as npm install --prefix <folder> --no-save --ignore-scripts esbuild@0.28.2, and name it with --esbuild <folder>/node_modules/esbuild.`,
      fields
    )
  };
}

/**
 * `egret export`: the game in `project` (this folder unless named) for `target`, written to `out`, a path that must
 * not exist yet. The kind of folder decides the delegate (EXPORT_ROUTES); a target with no delegate for it is "not
 * available". Options other than `target`, `project` and `out` are those of the delegate: `esbuild` for the bundling
 * exporters, `entry`, `appid`, `orientation`, `name`, `minify`, `subpackages` and `playwright` for WeChat, and
 * `sourcemap` and `capabilityReport` for the native targets. An option the route does not take is a usage error.
 */
export async function exportProject(options = {}, context = engineContext()) {
  const { target } = options;
  if (target === undefined)
    return usage('export', `Name the target: ${EXPORT_TARGETS.slice(0, -1).join(', ')} or ${EXPORT_TARGETS.at(-1)}.`);
  if (!EXPORT_TARGETS.includes(target))
    return usage(
      'export',
      `${target} is not a target; the targets are ${EXPORT_TARGETS.slice(0, -1).join(', ')} and ${EXPORT_TARGETS.at(-1)}.`
    );
  const fields = { target };
  if (typeof options.out !== 'string' || options.out === '')
    return usage('export', 'Name a new output path with --out.', fields);
  const project = path.resolve(context.cwd, options.project ?? '.');
  if (!isDirectory(project)) return usage('export', `There is no folder ${project}.`, fields);
  const out = path.resolve(context.cwd, options.out);
  const routes = EXPORT_ROUTES[target];
  const kind = folderKind(project, Object.keys(routes));
  if (kind === undefined) {
    const takes = Object.keys(routes)
      .map(name => PROJECT_KINDS[name].name)
      .join(' or ');
    const found = folderKind(project);
    if (found === undefined)
      return unavailable(
        'export',
        `${project} has no wing.project.json, project.json or index.html, so it is not a folder ${target} export takes (${takes}).`,
        fields
      );
    const reason = UNAVAILABLE_REASONS[`${target}/${found}`];
    return unavailable(
      'export',
      reason ??
        `${target} export takes ${takes}; ${project} is ${PROJECT_KINDS[found].name}, and this repository has no ${target} exporter for it.`,
      fields
    );
  }
  const route = routes[kind];
  for (const key of Object.keys(FLAG_OF))
    if (options[key] !== undefined && !route.options.includes(key))
      return usage(
        'export',
        `${FLAG_OF[key]} does not apply to ${target} export of ${PROJECT_KINDS[kind].name}.`,
        fields
      );
  if (fs.existsSync(out)) return usage('export', `The output path must not exist yet: ${out}`, fields);
  const file = route.script ?? route.module;
  if (!fs.existsSync(path.join(context.root, file))) return missingDelegate('export', file, fields);
  const step = `${target}/${kind}`;
  const finish = (outputPath, outputKind, delegate, details, diagnostics = [], exitCode = EXIT.OK) =>
    commandResult('export', {
      ...fields,
      exitCode,
      summary:
        exitCode === EXIT.OK
          ? `Exported ${PROJECT_KINDS[kind].name} for ${target}: ${outputPath}`
          : `egret export ${target} failed.`,
      outputs: [{ kind: outputKind, path: outputPath, description: OUTPUT_DESCRIPTIONS[step] }],
      diagnostics: [...diagnostics, diagnostic('info', CODES.NEXT_STEP, NEXT_STEPS[step])],
      delegate,
      ...(details === undefined ? {} : { details })
    });

  if (kind === 'native') {
    const esbuild = findEsbuild(options, project, context, fields);
    if (esbuild.error) return esbuild.error;
    const args =
      target === 'android'
        ? ['--project', project, '--esbuild', esbuild.path, '--out', out]
        : ['--esbuild', esbuild.path, '--project', project, '--out', out];
    if (options.sourcemap) args.push('--sourcemap');
    if (options.capabilityReport) args.push('--capability-report');
    const delegate = { script: route.script, args };
    const ran = await context.spawnNode(path.join(context.root, route.script), args, {
      cwd: context.root,
      capture: context.capture
    });
    if (ran.status !== 0) return scriptFailed('export', delegate, ran, fields);
    if (!fs.existsSync(out))
      return failure(
        'export',
        EXIT.FAILED,
        CODES.DELEGATE_FAILED,
        `${route.script} exited with 0 but wrote nothing at ${out}.`,
        { ...fields, delegate }
      );
    return finish(out, 'folder', delegate, captured(ran));
  }

  if (kind === 'browser') {
    const esbuild = findEsbuild(options, project, context, fields);
    if (esbuild.error) return esbuild.error;
    const playwright = options.playwright === undefined ? undefined : path.resolve(context.cwd, options.playwright);
    if (playwright !== undefined && !fs.existsSync(playwright))
      return usage('export', `There is no Playwright at ${playwright}.`, fields);
    const delegate = { module: route.module, function: route.function };
    let bundler;
    try {
      bundler = context.requireModule(esbuild.path);
    } catch (error) {
      return prerequisite('export', `The esbuild at ${esbuild.path} cannot be loaded: ${error.message}`, fields);
    }
    let report, transcoder;
    try {
      const wechat = await context.load(path.join(context.root, route.module));
      if (playwright !== undefined)
        transcoder = await wechat.chromiumTranscoder((await context.load(playwright)).chromium);
      report = await wechat.exportWechat({
        esbuild: bundler,
        gameDir: project,
        out,
        entry: options.entry,
        appid: options.appid,
        orientation: options.orientation,
        name: options.name,
        minify: options.minify ?? true,
        transcode: transcoder?.transcode,
        subpackages: options.subpackages ?? []
      });
    } catch (error) {
      return moduleFailed('export', delegate, error, fields);
    } finally {
      await transcoder?.close();
    }
    const found = [];
    if (!report.withinTotal)
      found.push(
        diagnostic(
          'error',
          CODES.WECHAT_TOTAL,
          `The package with its subpackages is ${report.totalBytes} bytes, larger than WeChat's 30 MB.`
        )
      );
    if (!report.withinMainPackage)
      found.push(
        diagnostic(
          'warning',
          CODES.WECHAT_MAIN_PACKAGE,
          `The main package is ${report.mainPackageBytes} bytes, larger than WeChat's 4 MB: move assets to a subpackage (--subpackage name=folder) or load them from a CDN.`
        )
      );
    if (report.webp?.length)
      found.push(
        diagnostic(
          'warning',
          CODES.WECHAT_WEBP,
          `WeChat on some phones does not decode WebP; give --playwright <Playwright index.mjs> to write these as JPEG or PNG: ${report.webp.join(', ')}`
        )
      );
    if (report.refused?.length)
      found.push(
        diagnostic('warning', CODES.WECHAT_REFUSED, `WeChat will not upload these files: ${report.refused.join(', ')}`)
      );
    for (const warning of report.warnings ?? []) found.push(diagnostic('warning', CODES.DELEGATE_WARNING, warning));
    return finish(out, 'folder', delegate, report, found, report.withinTotal ? EXIT.OK : EXIT.FAILED);
  }

  // An Egret Wing project: Wing's own exporter, with the engine the game runs on and Wing's runtime.
  const delegate = { module: route.module, function: route.function };
  let exporter, versions;
  try {
    exporter = await context.load(path.join(context.root, route.module));
    versions = await context.load(path.join(context.root, 'Wing', 'server', 'engine-versions.mjs'));
  } catch (error) {
    if (error?.code === 'ERR_MODULE_NOT_FOUND')
      return prerequisite(
        'export',
        `Wing's server modules cannot be loaded (${error.message}): install Wing's dependencies with npm ci --ignore-scripts in Wing/.`,
        fields
      );
    return moduleFailed('export', delegate, error, fields);
  }
  let meta;
  try {
    meta = JSON.parse(fs.readFileSync(path.join(project, 'wing.project.json'), 'utf8'));
  } catch (error) {
    return failure('export', EXIT.FAILED, CODES.FAILED, `wing.project.json cannot be read: ${error.message}`, fields);
  }
  const name = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(String(meta?.id ?? ''))
    ? meta.id
    : path.basename(project).replace(/[^A-Za-z0-9._-]/g, '-') || 'game';
  const sdkPath = path.join(context.root, 'Wing', 'public', 'runtime', 'wing-sdk.mjs');
  let bytes, fileName;
  try {
    const vendorDir = versions.projectEngineDir(project);
    if (route.function === 'exportPlayableHtml') {
      bytes = await exporter.exportPlayableHtml({ projectDir: project, vendorDir, sdkPath });
      fileName = `${name}-playable.html`;
    } else {
      bytes = await exporter.exportWechatMiniGameZip({
        projectDir: project,
        vendorDir,
        sdkPath,
        platform: route.platform
      });
      fileName = `${name}-${route.platform}-minigame.zip`;
    }
  } catch (error) {
    return moduleFailed('export', delegate, error, fields);
  }
  fs.mkdirSync(out, { recursive: true });
  const written = path.join(out, fileName);
  fs.writeFileSync(written, bytes);
  return finish(written, 'file', delegate, { bytes: fs.statSync(written).size });
}

/** Parses the arguments of `command` and runs it: `{ result }`, and `server` for a listening `serve`. */
export async function runEngineCommand(command, argv, context = engineContext()) {
  const parsed = parseEngineArgs(command, argv);
  if (parsed.error) return { result: usage(command, parsed.error) };
  if (command === 'serve') return serve(parsed.options, context);
  if (command === 'build') return { result: await build(parsed.options, context) };
  if (command === 'doctor') return { result: await doctor(parsed.options, context) };
  return { result: await exportProject(parsed.options, context) };
}

/** The human text of a result of this file: doctor lists every check; the others as tools/egret-result.mjs prints. */
export function engineText(result) {
  if (result.command !== 'doctor' || !Array.isArray(result.details?.checks)) return resultText(result);
  const lines = [result.summary];
  for (const check of result.details.checks)
    lines.push(
      `${(check.ok ? 'ok' : 'failed').padEnd(8)}${check.name}  ${check.actual ?? 'missing'}` +
        (check.ok ? '' : `  ${check.repair}`)
    );
  return lines.join('\n') + '\n';
}
