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
import { CODES, DETAIL_FLAG, EXIT, commandResult, diagnostic, failureReason, resultText } from './egret-result.mjs';

/** Why a script failed, and the result as --json prints it, for the Wing MCP server as for tools/egret.mjs. */
export { compactResult, failureReason } from './egret-result.mjs';

/** The checkout this file belongs to. */
export const ROOT = fileURLToPath(new URL('..', import.meta.url));
/** The commands of this file, in the order the usage lists them. */
export const ENGINE_COMMANDS = Object.freeze(['serve', 'build', 'export', 'doctor', 'dev', 'api']);
export const DEV_OPERATIONS = Object.freeze(['reload', 'inspect', 'screenshot', 'advance', 'input', 'stop']);
export const DEV_INPUTS = Object.freeze(['key', 'hold', 'letGo', 'tap', 'move', 'press', 'release']);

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

/** The targets of `export`, in usage order. */
export const EXPORT_TARGETS = Object.freeze(Object.keys(EXPORT_ROUTES));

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

/** One set of CLI parameters drives parsing and help. Positions are zero-based after the command name. */
const PARAMETERS = {
  api: {
    symbol: { type: 'string', position: 0, required: true, format: 'Name[.member]' },
    module: { flag: '--module', type: 'string', optionalPrefix: true },
    project: { flag: '--project', type: 'string' },
    version: { flag: '--version', type: 'string', exact: true }
  },
  dev: { folder: { position: 0, type: 'string', default: '.' }, playwright: { flag: '--playwright', type: 'string' } },
  serve: { port: { flag: '--port', type: 'integer', minimum: 0, maximum: 65535, default: DEFAULT_PORT } },
  build: {},
  doctor: { preinstall: { flag: '--preinstall', type: 'boolean' }, strict: { flag: '--strict', type: 'boolean' } },
  export: {
    target: { position: 0, type: 'string', required: true, enum: EXPORT_TARGETS },
    project: { position: 1, type: 'string', default: '.' },
    out: { flag: '--out', type: 'string', required: true, mustNotExist: true },
    esbuild: { flag: '--esbuild', type: 'string' },
    entry: { flag: '--entry', type: 'string' },
    appid: { flag: '--appid', type: 'string' },
    orientation: { flag: '--orientation', type: 'string', enum: ['portrait', 'landscape'] },
    name: { flag: '--name', type: 'string' },
    minify: { flag: '--no-minify', type: 'boolean', value: false },
    subpackages: { flag: '--subpackage', type: 'string', repeatable: true, format: 'name=folder' },
    playwright: { flag: '--playwright', type: 'string' },
    sourcemap: { flag: '--sourcemap', type: 'boolean' },
    capabilityReport: { flag: '--capability-report', type: 'boolean' }
  }
};
const FLAGS = Object.fromEntries(
  ENGINE_COMMANDS.map(command => [
    command,
    new Map(
      Object.entries(PARAMETERS[command])
        .filter(([, spec]) => spec.flag)
        .map(([key, spec]) => [spec.flag, { key, ...spec }])
    )
  ])
);
const CHECKOUT_FILES = {
  api: 'tools/egret-api.mjs',
  dev: 'tools/egret-dev.mjs',
  serve: 'tools/serve-example.mjs',
  build: 'tools/build.mjs',
  doctor: 'tools/doctor.mjs'
};
const ENGINE_ENTRY = 'packages/engine/dist/index.js';

const detail = { type: 'boolean', description: "Keep the delegate's report (--detail). 保留执行详情。" };
const projectId = { type: 'string', minLength: 1 };
const target = { type: 'string', enum: EXPORT_TARGETS };

/** Build the MCP definition once so help and tools/list publish the same description and input schema. */
function operation(action, description, wing) {
  const mcp = wing
    ? {
        name: wing.name,
        description: description + ' ' + wing.zh,
        inputSchema: {
          type: 'object',
          properties: wing.properties,
          ...(wing.required ? { required: wing.required } : {})
        }
      }
    : null;
  return { operation: action, description, mcp };
}
const OPERATIONS = {
  api: operation('read-signature', 'Find a public declaration in a built checkout or installed @egret/engine package.'),
  dev: {
    ...operation('local-session', 'Run a fixed local game over stdin/stdout JSONL with a paused browser clock.'),
    operations: DEV_OPERATIONS,
    inputs: DEV_INPUTS
  },
  serve: operation('listen', 'Serve checkout examples on the loopback address until stopped.'),
  build: operation('build-engine', 'Build the engine packages of this checkout with tools/build.mjs.', {
    name: 'wing_build_engine',
    properties: { detail },
    zh: '构建当前检出的引擎包。'
  }),
  export: operation(
    'write-export',
    'Export a game into a new folder. Inspect the target first with help --json or wing_describe_commands. Native targets require a portable RSDK project with project.json.',
    {
      name: 'wing_export_project',
      properties: {
        projectId,
        target,
        out: { type: 'string', description: 'New absolute output path. 新的绝对输出路径。' },
        detail
      },
      required: ['projectId', 'target', 'out'],
      zh: '导出游戏到新目录。先用 help --json 或 wing_describe_commands 查询目标。原生目标需要带 project.json 的可移植 RSDK 工程。'
    }
  ),
  doctor: operation(
    'inspect-toolchain',
    'Check the toolchain and installation of this checkout with tools/doctor.mjs.',
    {
      name: 'wing_doctor',
      properties: { strict: { type: 'boolean' }, preinstall: { type: 'boolean' }, detail },
      zh: '检查当前检出的工具链与安装。'
    }
  )
};

/** The Wing adapter names projects by workspace ID. Only the listed inputs are accepted by that adapter. */
export const DISCOVERY_TOOL = {
  name: 'wing_describe_commands',
  description:
    'List checkout commands and inspect export routes for a projectId and optional target without running them. 查询引擎命令和指定工程、目标的导出路径，不执行命令。',
  inputSchema: {
    type: 'object',
    properties: { projectId, target },
    additionalProperties: false,
    dependencies: { target: ['projectId'] }
  }
};
export const WING_COMMAND_TOOLS = [
  DISCOVERY_TOOL,
  ...ENGINE_COMMANDS.map(name => OPERATIONS[name].mcp).filter(Boolean)
];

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
  // The API delegate resolves positional module names and member overloads without loading a game.
  if (command === 'api') return { options: { args: argv } };
  const options = {},
    positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    const spec = FLAGS[command].get(arg);
    if (!spec) return { error: `Unknown option ${arg} for ${command}.` };
    const { key } = spec;
    if (key in options && !spec.repeatable) return { error: `Give ${arg} only once.` };
    if (spec.type === 'boolean') options[key] = spec.value ?? true;
    else {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) return { error: `${arg} takes a value.` };
      i++;
      if (arg === '--subpackage') {
        const at = value.indexOf('=');
        if (at <= 0 || at === value.length - 1) return { error: '--subpackage takes name=folder.' };
        (options.subpackages ??= []).push({ name: value.slice(0, at), root: value.slice(at + 1) });
      } else if (key === 'port') {
        if (!/^\d{1,5}$/.test(value) || Number(value) > spec.maximum)
          return { error: '--port takes a port from 0 to 65535.' };
        options.port = Number(value);
      } else options[key] = value;
    }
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

/** Discovery and execution use the same file checks before loading a checkout command. */
function checkoutStatus(name, root) {
  const delegate = CHECKOUT_FILES[name];
  if (!regularFile(path.join(root, delegate)))
    return {
      delegate,
      available: false,
      code: CODES.UNAVAILABLE,
      reason: 'missing-delegate',
      next: 'restore-checkout',
      message: `This checkout has no ${delegate}, which ${name} hands its work to.`
    };
  if (name === 'serve' && !regularFile(path.join(root, ENGINE_ENTRY)))
    return {
      delegate,
      available: false,
      code: CODES.PREREQUISITE,
      reason: 'missing-engine',
      next: 'build-engine',
      message: 'The engine of this checkout is not built: run pnpm setup:dev, or egret build, first.'
    };
  return { delegate, available: true };
}

function checkoutFailure(name, { code, message, reason, next }) {
  return failure(name, code === CODES.UNAVAILABLE ? EXIT.UNAVAILABLE : EXIT.FAILED, code, message, {
    diagnostics: [diagnostic('error', code, message, { reason, next })]
  });
}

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
  const status = checkoutStatus('serve', context.root);
  if (!status.available) return { result: checkoutFailure('serve', status) };
  const module = status.delegate;
  const file = path.join(context.root, module);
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
  const status = checkoutStatus('build', context.root);
  if (!status.available) return checkoutFailure('build', status);
  const script = status.delegate;
  const file = path.join(context.root, script);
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
  const status = checkoutStatus('doctor', context.root);
  if (!status.available) return checkoutFailure('doctor', status);
  const module = status.delegate;
  const file = path.join(context.root, module);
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

function isDirectory(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

function regularFile(file) {
  try {
    return fs.lstatSync(file).isFile();
  } catch {
    return false;
  }
}

/** A marker is data. Never follow a link, open a device or load code from a game to decide its kind. */
function readMarker(project, kind) {
  const marker = PROJECT_KINDS[kind].marker;
  const file = path.join(project, marker);
  try {
    // RSDK's inputFile requires authored case even on a case-insensitive filesystem.
    if (kind === 'native' && !fs.readdirSync(project).includes(marker)) return undefined;
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (!stat) return undefined;
    if (!stat.isFile()) return { invalid: true };
    if (kind === 'browser') return {};
    const meta = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(fs.readFileSync(file)));
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return { invalid: true };
    return { meta };
  } catch {
    return { invalid: true };
  }
}

/** Cache only for this request. A later export checks the files again. */
function projectMarkers(project) {
  const seen = new Map();
  return kind => {
    if (!seen.has(kind)) seen.set(kind, readMarker(project, kind));
    return seen.get(kind);
  };
}

function routeInfo(target, projectKind, root) {
  const route = EXPORT_ROUTES[target][projectKind];
  const delegate = route.script ?? route.module;
  return {
    projectKind,
    marker: PROJECT_KINDS[projectKind].marker,
    delegate,
    delegatePresent: regularFile(path.join(root, delegate)),
    ...(route.function ? { function: route.function } : {}),
    options: route.options,
    output: OUTPUT_DESCRIPTIONS[`${target}/${projectKind}`]
  };
}

/** Select in target order. An invalid higher-priority marker must never redirect a request to another exporter. */
function planExport(target, project, marker, root) {
  const candidates = Object.keys(EXPORT_ROUTES[target]);
  const requiredMarkers = candidates.map(kind => PROJECT_KINDS[kind].marker);
  const refused = (reason, next, message, extra = {}) => ({
    available: false,
    exitCode: EXIT.UNAVAILABLE,
    code: CODES.UNAVAILABLE,
    reason,
    requiredMarkers,
    next,
    message,
    ...extra
  });
  const kind = candidates.find(marker);
  if (!kind) {
    const takes = candidates.map(name => PROJECT_KINDS[name].name).join(' or ');
    const found = Object.keys(PROJECT_KINDS).find(name => marker(name) && !marker(name).invalid);
    const message = found
      ? (UNAVAILABLE_REASONS[`${target}/${found}`] ??
        `${target} export takes ${takes}; ${project} is ${PROJECT_KINDS[found].name}, and this repository has no ${target} exporter for it.`)
      : `${project} has no wing.project.json, project.json or index.html, so it is not a folder ${target} export takes (${takes}).`;
    const next = candidates.includes('native')
      ? 'use-portable-rsdk-project'
      : target === 'web' && found === 'browser'
        ? 'serve-existing-browser-files'
        : 'use-matching-project';
    return refused(found ? 'unsupported-project' : 'missing-marker', next, message, { detectedKind: found ?? null });
  }
  const info = routeInfo(target, kind, root);
  if (marker(kind).invalid)
    return refused(
      'invalid-marker',
      'repair-project-marker',
      `${info.marker} must be a regular file, not a link.` +
        (kind === 'browser' ? '' : ' Supply a readable UTF-8 JSON object.'),
      info
    );
  if (!info.delegatePresent)
    return refused(
      'missing-delegate',
      'restore-checkout',
      `This checkout has no ${info.delegate}, which export hands its work to.`,
      info
    );
  return { available: true, ...info };
}

function routeDiagnostic({ code, message, reason, requiredMarkers, next, marker, delegate, detectedKind }) {
  return diagnostic('error', code, message, {
    reason,
    requiredMarkers,
    next,
    ...(marker ? { marker, delegate } : { detectedKind })
  });
}

function checkoutTools(root) {
  return ENGINE_COMMANDS.map(name => {
    const tool = { name, ...OPERATIONS[name], parameters: PARAMETERS[name] };
    if (name === 'export')
      return {
        ...tool,
        routes: Object.fromEntries(
          EXPORT_TARGETS.map(target => [
            target,
            Object.keys(EXPORT_ROUTES[target]).map(kind => routeInfo(target, kind, root))
          ])
        )
      };
    return { ...tool, ...checkoutStatus(name, root) };
  });
}

function invalidTarget(target) {
  if (target === undefined)
    return `Name the target: ${EXPORT_TARGETS.slice(0, -1).join(', ')} or ${EXPORT_TARGETS.at(-1)}.`;
  if (!EXPORT_TARGETS.includes(target))
    return `${typeof target === 'string' ? target : 'The value'} is not a target; the targets are ${EXPORT_TARGETS.slice(0, -1).join(', ')} and ${EXPORT_TARGETS.at(-1)}.`;
}

/** Inspect checkout routes only. No output path, package lookup, toolchain check or exporter is required. */
export function describeCommands({ project, target } = {}, context = engineContext()) {
  const scope = 'checkout-route-only';
  if (target !== undefined) {
    const error = invalidTarget(target);
    if (error) return usage('help', error);
    if (project === undefined) return usage('help', 'Name a project to inspect a target.');
  }
  if (project === undefined)
    return commandResult('help', {
      scope,
      globalOptions: [
        { flag: '--json', type: 'boolean' },
        { flag: DETAIL_FLAG, type: 'boolean', requires: '--json' }
      ],
      tools: checkoutTools(context.root),
      discovery: { parameters: HELP_PARAMETERS, mcp: DISCOVERY_TOOL }
    });
  if (typeof project !== 'string' || !project) return usage('help', 'Name a project folder.');
  const folder = path.resolve(context.cwd, project);
  if (!isDirectory(folder)) return usage('help', `There is no folder ${folder}.`);
  const marker = projectMarkers(folder);
  const targets = target === undefined ? EXPORT_TARGETS : [target];
  const routes = Object.fromEntries(targets.map(name => [name, planExport(name, folder, marker, context.root)]));
  const allowed = targets.filter(name => routes[name].available);
  return commandResult('help', {
    scope,
    exports: { allowed, routes },
    exitCode: allowed.length ? EXIT.OK : EXIT.UNAVAILABLE,
    diagnostics: allowed.length ? [] : targets.map(name => routeDiagnostic(routes[name]))
  });
}

const HELP_PARAMETERS = {
  project: { flag: '--project', type: 'string' },
  target: { flag: '--target', type: 'string', enum: EXPORT_TARGETS, requires: 'project' }
};
export function commandHelp(argv, context = engineContext()) {
  const options = {};
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i],
      value = argv[i + 1];
    const key = Object.keys(HELP_PARAMETERS).find(key => HELP_PARAMETERS[key].flag === flag);
    if (!key || !value || value.startsWith('--') || Object.hasOwn(options, key))
      return usage('help', 'Use help --json [--project <folder> [--target <target>]].');
    options[key] = value;
  }
  return describeCommands(options, context);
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
  const error = invalidTarget(target);
  if (error) return usage('export', error);
  const fields = { target };
  if (typeof options.out !== 'string' || options.out === '')
    return usage('export', 'Name a new output path with --out.', fields);
  if (options.project !== undefined && (typeof options.project !== 'string' || !options.project))
    return usage('export', 'Name a project folder.', fields);
  const project = path.resolve(context.cwd, options.project ?? '.');
  if (!isDirectory(project)) return usage('export', `There is no folder ${project}.`, fields);
  const out = path.resolve(context.cwd, options.out);
  const marker = projectMarkers(project);
  const plan = planExport(target, project, marker, context.root);
  if (!plan.available) return unavailable('export', plan.message, { ...fields, diagnostics: [routeDiagnostic(plan)] });
  const kind = plan.projectKind;
  const route = EXPORT_ROUTES[target][kind];
  for (const { key, flag } of FLAGS.export.values())
    if (key !== 'out' && options[key] !== undefined && !route.options.includes(key))
      return usage('export', `${flag} does not apply to ${target} export of ${PROJECT_KINDS[kind].name}.`, fields);
  if (fs.existsSync(out)) return usage('export', `The output path must not exist yet: ${out}`, fields);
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
    // Files left out that the game may load. Code, pages and tool folders, left out as intended, are only counted in
    // the report (left, leftCounts).
    const leftOut = reason => (report.left ?? []).filter(row => row.reason === reason).map(row => row.path);
    if (leftOut('not-named').length)
      found.push(
        diagnostic(
          'warning',
          CODES.DELEGATE_WARNING,
          `Left out of the package, as neither the code nor index.html names them: ${leftOut('not-named').join(', ')}. A file the game loads by a name it builds is carried from a folder such as assets/.`
        )
      );
    if (leftOut('not-a-file').length)
      found.push(
        diagnostic(
          'warning',
          CODES.DELEGATE_WARNING,
          `Left out of the package, as they are not files: ${leftOut('not-a-file').join(', ')}`
        )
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
  const { meta } = marker(kind);
  const name =
    typeof meta.id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(meta.id)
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

/** Parses the arguments of `command` and runs it: `{ result }`, plus a `server` for serve or a `session` for dev. */
export async function runEngineCommand(command, argv, context = engineContext()) {
  const parsed = parseEngineArgs(command, argv);
  if (parsed.error)
    return {
      result: usage(command, command === 'dev' ? 'Use dev [<folder>] [--playwright <index.mjs>].' : parsed.error)
    };
  if (command === 'api') {
    const status = checkoutStatus(command, context.root);
    if (!status.available) return { result: checkoutFailure(command, status) };
    try {
      const { queryApi, apiText } = await context.load(path.join(context.root, status.delegate));
      const result = queryApi(parsed.options.args, context.root);
      return { result, apiOutput: apiText(result) };
    } catch {
      return { result: prerequisite(command, 'Check the compiler installation and the built declarations.') };
    }
  }
  if (command === 'dev') {
    const status = checkoutStatus(command, context.root);
    if (!status.available) return { result: checkoutFailure(command, status) };
    try {
      const { startDev } = await context.load(path.join(context.root, status.delegate));
      const session = await startDev(parsed.options, context.cwd);
      if (session.error === 'project')
        return {
          result: usage(command, 'Use a local project directory under the working folder with a regular index.html.')
        };
      if (!session.error)
        return {
          session,
          result: commandResult(command, {
            protocol: 'jsonl',
            clock: 'playwright-fixed',
            operations: DEV_OPERATIONS,
            inputs: DEV_INPUTS
          })
        };
    } catch {
      // Do not send import errors, host paths or browser diagnostics to a protocol client.
    }
    return {
      result: prerequisite(
        command,
        'Check the trusted Playwright installation, its Chromium executable and the local game entry.'
      )
    };
  }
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
