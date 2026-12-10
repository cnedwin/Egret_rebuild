// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { PNG } from 'pngjs';
import { runPlaytest, startPreview } from '../agent-playtest.mjs';
import { verifyGame } from '../verify-game.mjs';
import { rebuildProject } from './rebuild.mjs';
import { compileTheme } from './compile-theme.mjs';
import { compileClassic } from './compile-classic.mjs';
import { convertProject } from './convert.mjs';
import { hash, json, refuse } from './inspect.mjs';
import { inspectRoutes } from './inspect-routes.mjs';
import { discoverEngineBundle, discoverModulePath, inspectEngineBundle, runDoctor } from './doctor.mjs';
import { runGapReport } from './gap-report.mjs';
import { buildUpgradeProfile, upgradeConvertedProject } from './upgrade.mjs';

export const MIGRATE_CLI_VERSION = '1.0.4';
const skillSourceDir = fileURLToPath(new URL('./skill', import.meta.url));
const requiredChecks = ['first-action', 'round-finished', 'restart', 'first-action-after-restart', 'save-restored'];
const usage = `egret-migrate doctor [--cwd <directory>] [--engine <egret2d.mjs>]
egret-migrate gap-report --source <Egret 5 project> [--source-order <json>] [--resources <manifest>] [--theme <theme>] [--bones <json> | --auto-bones] [--merge-manifests] [--max-sources <1..4095>]
egret-migrate inspect --source <Egret 5 project> [--source-order <json>] [--merge-manifests] [--extra-assets <json>] [--auto-bones] [--max-sources <1..4095>] [--published <old compiled project>] [--prepared <prepared Android project> --android-run <launch.json>] [--compiler <trusted TypeScript-Plus>]
egret-migrate convert --source <Egret 5 project> --out <new directory> [--engine <egret2d.mjs>] [--engine-version <7.x.y>] [--esbuild <module>] [--merge-manifests] [--extra-assets <json>] [--auto-bones] [--max-sources <1..4095>] [--preset classic-parity|hd-smooth|pixel-crisp|mobile-ergonomic]
egret-migrate upgrade --source <converted project> --out <new directory> [--preset classic-parity|hd-smooth|pixel-crisp|mobile-ergonomic] [--esbuild <module>] [--backend auto|webgpu|webgl2] [--pixel-ratio <1..2> | --whole-scale] [--sampling exact|hardware] [--pad-hit-area <0..128>] [--semantics | --no-semantics] [--stats]
egret-migrate compile-theme --source <trusted legacy project> --classic <compiled scripts> --theme <relative theme> --playwright <module> --out <new directory> [--entry index.html] [--ready <project.ready>] [--namespaces <namespace,...>] [--executable <browser>]
egret-migrate compile-classic --source <Egret 5.3 project> --compiler <trusted typescript.js> --out <new directory> [--compiler-sha256 <hash>] [--baseline <receipt>] [--groups <json>] [--theme <relative-path>] [--theme-factories <project profile> | --compiled-theme <compile-theme output>] [--mode debug|release] [--target config|es2015]
egret-migrate rebuild --source <editable conversion> --out <new directory> [--esbuild <module>] [--transaction <json>]
egret-migrate verify [--old <working old HTML>] --converted <conversion directory> --scenario <trusted mjs> [--playwright <module>] --out <new directory>
egret-migrate preview --run <verified comparison directory> --address <private IPv4> [--qr-module <qrcode.mjs>]
egret-migrate skill [--out <agent skills directory>]
egret-migrate --version

For the original EraserSanGuoSha repository, pass --profile eraser-lobby or --profile eraser-table and --source <repository-root> to inspect or convert. Convert accepts --socket-url <loopback-origin> for a separate local game server and otherwise uses the page origin.

For matched Egret 5.3.x declarations, inspect reports ordered sources, module adapters, RES manifests and theme delivery. Review conversion.status and reasons before converting.\n\nClassic project inspection and conversion accept --source-order, --resources, --merge-manifests, --extra-assets, --theme, --bones (or --auto-bones), and --max-sources. Convert also accepts --preset, --transaction and --project-id. Verify accepts --executable and runs converted-only checkpoint verification when --old is omitted.
`;

const moduleAt = filename => import(pathToFileURL(path.resolve(filename)).href);
const readJSON = file => JSON.parse(fs.readFileSync(file, 'utf8'));

function resolveEsbuildPath(explicitValue, cwd) {
  const found = discoverModulePath(explicitValue, 'esbuild', 'EGRET_MIGRATE_ESBUILD', cwd);
  if (!found) refuse('MIGRATE_ARGUMENTS', 'Provide --esbuild <module> or install esbuild in node_modules.');
  return found;
}

function hasRequired(report) {
  return report.pass && requiredChecks.every((name, i) => report.checks.played?.checkpoints?.[i] === name);
}

export async function verifyMigration(options) {
  const root = path.resolve(options.converted);
  const scenarioPath = path.resolve(options.scenario);
  const scenarioBytes = fs.readFileSync(scenarioPath);
  const proof = readJSON(path.join(root, 'conversion.json'));
  const playwrightPath = discoverModulePath(options.playwright, 'playwright', 'EGRET_MIGRATE_PLAYWRIGHT', root);
  if (!playwrightPath)
    refuse('MIGRATE_ARGUMENTS', 'Provide --playwright <module> or install playwright in node_modules.');
  const playwright = await moduleAt(playwrightPath);
  // Playwright's CommonJS entry, which a package folder or an installed name resolves to, has its API on default.
  const chromium = playwright.chromium ?? playwright.default?.chromium;
  const driver = options.executable
    ? { launch: settings => chromium.launch({ ...settings, executablePath: options.executable }) }
    : chromium;
  const out = path.resolve(options.out);
  fs.mkdirSync(out);
  const scenario = path.join(out, 'scenario.mjs');
  fs.writeFileSync(scenario, scenarioBytes);

  let oldSummary = null;
  let oldPassed = true;
  if (options.old) {
    const oldFile = path.resolve(options.old);
    const oldOut = path.join(out, 'old');
    fs.mkdirSync(oldOut);
    const oldEntrySha256 = hash(fs.readFileSync(oldFile));
    const old = await verifyGame({
      chromium: driver,
      PNG,
      file: oldFile,
      out: oldOut,
      script: await moduleAt(scenario),
      scriptOnly: true
    });
    if (oldEntrySha256 !== hash(fs.readFileSync(oldFile)))
      refuse('MIGRATE_OLD_CHANGED', 'The old entry changed during the baseline run.');
    oldPassed = hasRequired(old);
    oldSummary = { entrySha256: oldEntrySha256, ...old };
  }

  const next = await runPlaytest({
    web: path.join(root, 'web'),
    project: path.join(root, 'web', 'project.json'),
    file: proof.browserFiles,
    playwright: path.resolve(playwrightPath),
    executable: options.executable && path.resolve(options.executable),
    out: path.join(out, 'new'),
    scenario,
    checkpoints: requiredChecks
  });
  const verdict = {
    schemaVersion: 1,
    mode: options.old ? 'side-by-side' : 'converted-only',
    status: oldPassed && next.status === 'passed' ? 'passed' : 'failed',
    scenarioSha256: hash(scenarioBytes),
    requiredChecks,
    old: oldSummary,
    new: { artifactSha256: next.artifact.sha256, revision: next.revision, status: next.status }
  };
  fs.writeFileSync(path.join(out, 'comparison.json'), json(verdict));
  return verdict;
}

async function inspectOrConvert(command, values) {
  if (command === 'doctor') return runDoctor({ cwd: values.cwd, engine: values.engine });
  if (command === 'gap-report') {
    return runGapReport({
      source: values.source,
      sources: values['source-order'] && readJSON(values['source-order']),
      resources: values.resources,
      theme: values.theme,
      bones: values.bones && readJSON(values.bones),
      maxSources: values['max-sources'] !== undefined ? Number(values['max-sources']) : undefined,
      mergeManifests: Boolean(values['merge-manifests']),
      autoBones: Boolean(values['auto-bones'])
    });
  }
  if (command === 'upgrade') {
    const esbuildPath = resolveEsbuildPath(values.esbuild, values.source);
    const semanticsFlag = values['no-semantics'] ? false : values.semantics ? true : undefined;
    return upgradeConvertedProject({
      source: values.source,
      out: values.out,
      esbuild: await moduleAt(esbuildPath),
      preset: values.preset,
      backend: values.backend,
      pixelRatio: values['pixel-ratio'],
      wholeScale: Boolean(values['whole-scale']),
      sampling: values.sampling,
      padHitArea: values['pad-hit-area'],
      semantics: semanticsFlag,
      stats: values.stats ? true : undefined
    });
  }
  if (command === 'compile-theme') return compileTheme(values);
  if (command === 'compile-classic') {
    return compileClassic({
      source: values.source,
      out: values.out,
      compiler: values.compiler,
      compilerSha256: values['compiler-sha256'],
      mode: values.mode,
      target: values.target,
      theme: values.theme,
      themeFactories: values['theme-factories'],
      compiledTheme: values['compiled-theme'],
      groups: values.groups ? readJSON(values.groups) : [],
      baseline: values.baseline ? readJSON(values.baseline) : undefined
    });
  }
  if (command === 'rebuild') {
    const esbuildPath = resolveEsbuildPath(values.esbuild, values.source);
    return rebuildProject({
      source: values.source,
      out: values.out,
      esbuild: await moduleAt(esbuildPath),
      transaction: values.transaction ? fs.readFileSync(values.transaction, 'utf8') : undefined
    });
  }
  const profile = values.profile;
  if (profile !== undefined && !['eraser-lobby', 'eraser-table'].includes(profile))
    refuse('MIGRATE_ARGUMENTS', 'Unknown migration profile.', { profile });
  if (values['socket-url'] !== undefined && !['eraser-lobby', 'eraser-table'].includes(profile))
    refuse('MIGRATE_ARGUMENTS', '--socket-url requires an Eraser network profile.');
  if (
    profile &&
    ['source-order', 'resources', 'theme', 'bones', 'movie-atlases'].some(key => values[key] !== undefined)
  )
    refuse(
      'MIGRATE_ARGUMENTS',
      'The lobby profile selects its source order, resource subset and skins from the repository.'
    );
  const config = {
    source: path.resolve(values.source),
    profile,
    sources: values['source-order'] && readJSON(values['source-order']),
    resources: values.resources,
    mergeManifests: Boolean(values['merge-manifests']),
    extraAssets: values['extra-assets'] && readJSON(values['extra-assets']),
    theme: values.theme,
    bones: values.bones && readJSON(values.bones),
    autoBones: Boolean(values['auto-bones']),
    maxSources: values['max-sources'] !== undefined ? Number(values['max-sources']) : undefined
  };
  if (command === 'inspect')
    return inspectRoutes(config.source, config, {
      published: values.published,
      prepared: values.prepared,
      launch: values['android-run'],
      compiler: values.compiler,
      compilerSha256: values['compiler-sha256']
    });
  let enginePath = values.engine;
  let engineVersion = values['engine-version'];
  if (!enginePath || !engineVersion) {
    const bundle = enginePath ? inspectEngineBundle(enginePath) : discoverEngineBundle(undefined, config.source);
    enginePath ??= bundle?.path;
    engineVersion ??= bundle?.version;
  }
  if (!enginePath || !engineVersion) {
    refuse(
      'MIGRATE_ARGUMENTS',
      'Provide --engine <egret2d.mjs> and --engine-version <7.x.y>, or place a versioned egret2d.mjs / @egret/2d in the workspace.'
    );
  }
  const esbuildPath = resolveEsbuildPath(values.esbuild, config.source);
  const upgrade = values.preset !== undefined ? buildUpgradeProfile({ preset: values.preset }) : undefined;
  return convertProject({
    ...config,
    out: values.out,
    engine: enginePath,
    engineVersion,
    projectId: values['project-id'],
    socketUrl: values['socket-url'],
    movieAtlases: values['movie-atlases'] && readJSON(values['movie-atlases']),
    esbuild: await moduleAt(esbuildPath),
    upgrade,
    transaction: values.transaction ? fs.readFileSync(values.transaction, 'utf8') : undefined
  });
}

const commands = {
  doctor: {
    need: [],
    extra: ['cwd', 'engine']
  },
  'gap-report': {
    need: ['source'],
    extra: ['source-order', 'resources', 'theme', 'bones', 'max-sources'],
    booleans: ['merge-manifests', 'auto-bones']
  },
  'compile-theme': {
    need: ['source', 'classic', 'theme', 'playwright', 'out'],
    extra: ['entry', 'ready', 'namespaces', 'executable']
  },
  'compile-classic': {
    need: ['source', 'compiler', 'out'],
    extra: ['compiler-sha256', 'mode', 'target', 'theme', 'theme-factories', 'compiled-theme', 'groups', 'baseline']
  },
  inspect: {
    need: ['source'],
    extra: [
      'profile',
      'source-order',
      'resources',
      'extra-assets',
      'theme',
      'bones',
      'max-sources',
      'published',
      'prepared',
      'android-run',
      'compiler',
      'compiler-sha256'
    ],
    booleans: ['merge-manifests', 'auto-bones']
  },
  convert: {
    need: ['source', 'out'],
    extra: [
      'engine',
      'engine-version',
      'esbuild',
      'profile',
      'socket-url',
      'source-order',
      'resources',
      'extra-assets',
      'theme',
      'bones',
      'max-sources',
      'preset',
      'movie-atlases',
      'transaction',
      'project-id'
    ],
    booleans: ['merge-manifests', 'auto-bones']
  },
  upgrade: {
    need: ['source', 'out'],
    extra: ['preset', 'esbuild', 'backend', 'pixel-ratio', 'sampling', 'pad-hit-area'],
    booleans: ['whole-scale', 'semantics', 'no-semantics', 'stats']
  },
  rebuild: { need: ['source', 'out'], extra: ['esbuild', 'transaction'] },
  verify: { need: ['converted', 'scenario', 'out'], extra: ['old', 'playwright', 'executable'] },
  preview: { need: ['run', 'address'], extra: ['qr-module'] },
  skill: { need: [], extra: ['out'] }
};

export async function runCli([command, ...args]) {
  if (!command || command === '--help' || command === '-h') {
    console.log(usage);
    return;
  }
  if (command === '--version' || command === '-v') {
    if (args.length > 0) refuse('MIGRATE_ARGUMENTS', usage);
    console.log(MIGRATE_CLI_VERSION);
    return;
  }
  const syntax = Object.hasOwn(commands, command) && commands[command];
  if (!syntax) refuse('MIGRATE_ARGUMENTS', usage);
  const { values } = parseArgs({
    args,
    options: Object.fromEntries([
      ...[...syntax.need, ...syntax.extra].map(name => [name, { type: 'string' }]),
      ...(syntax.booleans ?? []).map(name => [name, { type: 'boolean' }])
    ])
  });
  if (syntax.need.some(key => !values[key])) refuse('MIGRATE_ARGUMENTS', usage);
  if (command === 'skill') {
    const skillFiles = ['SKILL.md', 'SKILL.zh-CN.md'];
    if (!values.out) {
      console.log(json({ status: 'ok', version: MIGRATE_CLI_VERSION, skillDir: skillSourceDir, files: skillFiles }));
      return;
    }
    const destination = path.join(path.resolve(values.out), 'egret-migrate');
    if (fs.existsSync(destination)) {
      refuse('MIGRATE_SKILL_EXISTS', 'Destination skill folder already exists: ' + destination);
    }
    fs.mkdirSync(destination, { recursive: true });
    for (const file of skillFiles) fs.copyFileSync(path.join(skillSourceDir, file), path.join(destination, file));
    console.log(json({ status: 'ok', version: MIGRATE_CLI_VERSION, installed: destination, files: skillFiles }));
    return;
  }
  if (command === 'preview') {
    const verdict = readJSON(path.join(values.run, 'comparison.json'));
    const passing = path.join(values.run, 'new');
    const run = readJSON(path.join(passing, 'report.json'));
    if (verdict.status !== 'passed' || verdict.new.artifactSha256 !== run.artifact.sha256) {
      refuse('MIGRATE_PREVIEW_UNVERIFIED', 'Preview requires a passing comparison for this exact build.');
    }
    const qrPath = discoverModulePath(values['qr-module'], 'qrcode-generator', 'EGRET_MIGRATE_QR', values.run);
    if (!qrPath) refuse('MIGRATE_QR_MODULE', 'Provide --qr-module <qrcode.mjs> or install qrcode-generator.');
    const { default: qrcode } = await moduleAt(qrPath);
    if (typeof qrcode !== 'function') refuse('MIGRATE_QR_MODULE', 'Provide an installed qrcode-generator module.');
    const { server, ...report } = await startPreview(path.resolve(passing), values.address, qrcode);
    const close = () => {
      server.close();
      server.closeAllConnections();
    };
    const timeout = setTimeout(close, 15 * 60 * 1000);
    process.once('SIGINT', close);
    process.once('SIGTERM', close);
    server.once('close', () => {
      clearTimeout(timeout);
      process.removeListener('SIGINT', close);
      process.removeListener('SIGTERM', close);
    });
    console.log(json(report));
    return;
  }
  const report = command === 'verify' ? await verifyMigration(values) : await inspectOrConvert(command, values);
  console.log(json(report));
  if (report.status === 'failed') process.exitCode = 1;
}
