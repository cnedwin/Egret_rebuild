// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { basisFiles, inspectLegacyKtx2, ktx2Record, supportsLegacyKtx2 } from './ktx2.mjs';
import { bonesResourcePaths, bonesRuntimePaths } from './bones7.mjs';
import { PNG } from 'pngjs';
import { runPlaytest, startPreview } from '../agent-playtest.mjs';
import { samePhysicalPath } from '../lib/file-identity.mjs';
import { pictureChange, verifyGame } from '../verify-game.mjs';
import { MIGRATE_VERSION as MIGRATE_CLI_VERSION, TARGET_ENGINE_VERSION } from './compat/versions.mjs';
import { rebuildProject } from './rebuild.mjs';
import { compileTheme } from './compile-theme.mjs';
import { compileClassic } from './compile-classic.mjs';
import { convertProject } from './convert.mjs';
import { hash, json, readProjectFile, refuse } from './inspect.mjs';
import { comparePort, openBrowser } from './compare.mjs';
import { inspectRoutes } from './inspect-routes.mjs';
import { portProject } from './port.mjs';
import { runAuto, runGuard, runWeb } from './auto/command.mjs';
import { calledAs, helpOf, speaksChinese } from './auto/say.mjs';
import { beginRewrite } from './rewrite/project.mjs';
import { reviewRewrite } from './rewrite/review.mjs';
import { reviewSummary } from './rewrite/review-report.mjs';
import { studyProject } from './rewrite/study.mjs';
import {
  discoverEngineBundle,
  discoverModulePath,
  engineBannerVersion,
  engineInstallHint,
  runDoctor
} from './doctor.mjs';
import { compatibilityReport } from './compatibility.mjs';
import { runGapReport } from './gap-report.mjs';
import { buildUpgradeProfile, upgradeConvertedProject } from './upgrade.mjs';

export { MIGRATE_CLI_VERSION };
const skillSourceDir = fileURLToPath(new URL('./skill', import.meta.url));
const requiredChecks = ['first-action', 'round-finished', 'restart', 'first-action-after-restart', 'save-restored'];
const usage = `egret-migrate auto [--source <Egret 5 or Cocos Creator 3.8 project>] [--out <new project>] [--run <folder of the migration>] [--agent claude|codex|codebuddy|<trusted mjs>]... [--model <agent>=<model>]... [--effort <level>] [--codex-sandbox unelevated|elevated] [--workers <2>] [--explore <900>] [--steps <mjs>]... [--note <text>]... [--until plan] [--show] [--stay] [--no-judge | --judge] [--no-scout | --scout] [--no-open] [--port <number>] [--id <project-id>] [--title <name>] [--language zh-CN] [--view 720x1280] [--density 1] [--storage <json>] [--query <a=b>] [--seed 7] [--turns <24>] [--page <index.html>] [--old <folder of a running build>] [--without-3d] [--backend webgpu|webgl2] [--open-data-context <folder of the ranking of friends>] [--classic-modules <folder of an Egret 5 release>] [--engine <egret2d.mjs>] [--wing <folder of Egret Wing>] [--typescript <5.x module>] [--esbuild <module>] [--playwright <module>] [--executable <browser>] [--online]
egret-migrate guard [--project <project of the rewrite>] [--keep] [--from <version in Git>] [--out <new directory>] [--steps <mjs>]... [--query <a=b>] [--storage <json>] [--seed 7] [--view 720x1280] [--density 1] [--language zh-CN] [--backend webgpu|webgl2] [--seconds 900] [--no-open] [--online] [--wing <folder of Egret Wing>] [--playwright <module>] [--executable <browser>]
egret-migrate web [--project <project of the rewrite>] [--out <folder>] [--wing <folder of Egret Wing>]
egret-migrate study --source <Egret 5 or Cocos Creator 3.8 project> --out <new directory> [--steps <trusted mjs>]... [--explore <seconds>] [--turns <24>] [--old <folder of a running build>] [--view 720x1280] [--density 1] [--language zh-CN] [--storage <json>] [--query <a=b>] [--seed 7] [--seconds 300] [--page <index.html>] [--classic-modules <folder of an Egret 5 release>] [--engine <egret2d.mjs>] [--typescript <5.x module>] [--esbuild <module>] [--playwright <module>] [--executable <browser>] [--headed] [--online] [--confined] [--live <directory>]
egret-migrate rewrite --source <Egret 5 or Cocos Creator 3.8 project> --study <directory of study> --out <new directory> [--id <project-id>] [--title <name>] [--language zh-CN] [--notes zh-CN] [--old <folder of a running build>] [--open-data-context <folder of the ranking of friends>] [--typescript <5.x module>] [--playwright <module>] [--executable <browser>]
egret-migrate review --study <directory of study> --game <web pages of the rewrite, or its project> --out <new directory> [--steps <trusted mjs>]... [--project <project of the rewrite>] [--engine <egret2d.mjs>] [--old <folder of a running build>] [--view 720x1280] [--turned] [--density 1] [--backend webgpu|webgl2] [--language zh-CN] [--storage <json>] [--query <a=b>] [--seed 7] [--seconds 300] [--no-shaders] [--playwright <module>] [--executable <browser>] [--headed] [--online] [--confined] [--live <directory>]
egret-migrate port --source <Egret 5 project or its published web build> --out <new directory> [--release] [--page <index.html>] [--classic-modules <folder of an Egret 5 release>] [--engine <egret2d.mjs>] [--backend webgl2|webgpu|auto] [--typescript <5.x module>] [--esbuild <module>]
egret-migrate compare --ported <directory of port> --out <new directory> [--old <folder of the running Egret 5 build>] [--steps <trusted mjs>] [--turns <24>] [--view 720x1280] [--density 1] [--language zh-CN] [--query <a=b>] [--storage <json>] [--backend webgpu|webgl2] [--seed 7] [--seconds 300] [--raster gpu|cpu] [--playwright <module>] [--executable <browser>] [--headed] [--online]
egret-migrate doctor [--cwd <directory>] [--engine <egret2d.mjs>]
egret-migrate compatibility [--symbol <qualified name>] [--source-version <5.x.y>]
egret-migrate gap-report --source <Egret 5 project> [--allow-legacy-srgb] [--source-order <json> | --auto-source-order] [--extra-assets <json>] [--resources <manifest>] [--theme <theme>] [--bones <json> | --auto-bones] [--merge-manifests] [--max-sources <1..4095>] [--typescript <5.9.3 lib/typescript.js>]
egret-migrate inspect --source <Egret 5 project> [--target-host web|legacy-android] [--engine <egret2d.mjs>] [--source-order <json> | --auto-source-order] [--merge-manifests] [--extra-assets <json>] [--auto-bones] [--max-sources <1..4095>] [--published <old compiled project>] [--prepared <prepared Android project> --android-run <launch.json>] [--compiler <trusted TypeScript-Plus>] [--typescript <5.9.3 lib/typescript.js>]
egret-migrate convert --source <Egret 5 project> --out <new directory> [--strict-api] [--allow-legacy-srgb] [--source-order <json> | --auto-source-order] [--engine <egret2d.mjs>] [--engine-version <7.x.y>] [--esbuild <module>] [--merge-manifests] [--extra-assets <json>] [--auto-bones] [--movie-atlases <json>] [--max-sources <1..4095>] [--preset classic-parity|hd-smooth|pixel-crisp|mobile-ergonomic] [--typescript <5.9.3 lib/typescript.js>]
egret-migrate upgrade --source <converted project> --out <new directory> [--engine <egret2d.mjs> [--engine-version <7.x.y>]] [--preset classic-parity|hd-smooth|pixel-crisp|mobile-ergonomic] [--esbuild <module>] [--backend auto|webgpu|webgl2] [--pixel-ratio <1..2> | --whole-scale] [--sampling exact|hardware] [--pad-hit-area <0..128>] [--semantics | --no-semantics] [--stats] [--typescript <5.9.3 lib/typescript.js>] [--strict-api]
egret-migrate compile-theme --source <trusted legacy project> --classic <compiled scripts> --theme <relative theme> --playwright <module> --out <new directory> [--entry index.html] [--ready <project.ready>] [--namespaces <namespace,...>] [--executable <browser>]
egret-migrate compile-classic --source <Egret 5.3 project> --compiler <trusted typescript.js> --out <new directory> [--compiler-sha256 <hash>] [--baseline <receipt>] [--groups <json>] [--theme <relative-path>] [--theme-factories <project profile> | --compiled-theme <compile-theme output>] [--mode debug|release] [--target config|es2015]
egret-migrate rebuild --source <editable conversion> --out <new directory> [--esbuild <module>] [--transaction <json>] [--typescript <5.9.3 lib/typescript.js>] [--strict-api]
egret-migrate verify [--old <working old HTML> [--max-changed <0..1>]] --converted <conversion directory> --scenario <trusted mjs> [--playwright <module>] --out <new directory>
egret-migrate preview --run <verified comparison directory> --address <private IPv4> [--qr-module <qrcode.mjs>]
egret-migrate skill [--out <agent skills directory>]
egret-migrate --version

For the original EraserSanGuoSha repository, pass --profile eraser-lobby or --profile eraser-table and --source <repository-root> to inspect or convert. Convert accepts --socket-url <loopback-origin> for a separate local game server and otherwise uses the page origin.

For matched Egret 5.3.x declarations, inspect reports ordered sources, module adapters, RES manifests and theme delivery. Review conversion.status and reasons before converting.\n\nFor a missing classic manifest, --auto-source-order requires --typescript. Review the inferred order before use. Classic project inspection and conversion accept --source-order, --resources, --merge-manifests, --extra-assets, --theme, --bones (or --auto-bones), and --max-sources. Convert also accepts --preset, --transaction and --project-id. Verify accepts --executable and runs converted-only checkpoint verification when --old is omitted.
`;

/** The names of the skill's files: how to convert or port a game, and how to write one anew, for each kind of game. */
const skillFiles = fs
  .readdirSync(skillSourceDir)
  .filter(name => name.endsWith('.md'))
  .sort();

/** Begins a rewrite. A browser opens only for pictures that are no PNG and for the screens of the original. */
async function rewriteProject(values) {
  let opened;
  try {
    return await beginRewrite({
      ...values,
      engineVersion: TARGET_ENGINE_VERSION,
      guide: name => path.join(skillSourceDir, name),
      browser: () => (opened ??= openBrowser(values, 'gpu'))
    });
  } finally {
    // A browser that did not open has already said so.
    await opened?.then(
      browser => browser.close(),
      () => {}
    );
  }
}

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

// Compare only named, actually recorded shots from these runs. Checkpoint calls alone do not take pictures.
export function compareMigrationPictures(out, original, converted, maxChanged) {
  function read(directory, files, name) {
    const file = 'played-' + name + '.png';
    const owner = path.join(out, directory);
    const expected = path.join(owner, file);
    if (files.filter(item => samePhysicalPath(item, expected)).length !== 1) return null;
    const { bytes, identity } = readProjectFile(owner, file, 64 * 1024 * 1024);
    // Refuse an oversized raster before allocating a full RGBA pair.
    if (bytes.length < 24 || bytes.readUInt32BE(16) * bytes.readUInt32BE(20) > 16777216) return null;
    const png = PNG.sync.read(bytes);
    return { png, record: { width: png.width, height: png.height, sha256: identity.sha256 } };
  }
  const checkpoints = requiredChecks.map(name => {
    const before = read('old', original, name);
    const after = read('new/browser', converted, name);
    const sameSize = before && after && before.png.width === after.png.width && before.png.height === after.png.height;
    return {
      name,
      old: before?.record ?? null,
      new: after?.record ?? null,
      status: !before || !after ? 'unavailable' : sameSize ? 'compared' : 'size-mismatch',
      changed: sameSize ? pictureChange(before.png, after.png) : null
    };
  });
  return {
    mode: maxChanged === undefined ? 'report' : 'enforce',
    maxChanged: maxChanged ?? null,
    passed:
      maxChanged === undefined ? null : checkpoints.every(item => item.changed !== null && item.changed <= maxChanged),
    checkpoints
  };
}

export async function verifyMigration(options) {
  const threshold = options['max-changed'];
  if (threshold !== undefined && (!options.old || !/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(threshold))) {
    refuse('MIGRATE_ARGUMENTS', '--max-changed requires --old and a decimal share from 0 to 1.');
  }
  const root = path.resolve(options.converted);
  const scenarioPath = path.resolve(options.scenario);
  const scenarioBytes = fs.readFileSync(scenarioPath);
  const proof = readJSON(path.join(root, 'conversion.json'));
  const projectFile = readProjectFile(root, 'web/project.json');
  const project = JSON.parse(projectFile.bytes);
  const projectHash = projectFile.identity.sha256;
  const engine = readProjectFile(root, 'web/egret2d.mjs');
  const declared = engineBannerVersion(engine.bytes);
  if (
    proof.status !== 'converted' ||
    project.versions?.engineVersion !== proof.target?.version ||
    !/^7\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/.test(proof.target?.version ?? '') ||
    (declared && declared !== proof.target.version) ||
    project.projectId !== proof.projectId ||
    !Array.isArray(project.files) ||
    !Array.isArray(proof.browserFiles) ||
    !proof.browserFiles.includes('egret2d.mjs') ||
    engine.identity.sha256 !== proof.target.sha256
  ) {
    refuse('MIGRATE_VERIFY_TARGET', 'Restore the converted project and its pinned engine before verification.');
  }
  const client = project.entities?.find(entity => entity.id === 'e_client')?.data;
  // Check the actual RES pages and the trusted Web worker before play, then
  // compare the staged bytes again in case a baseline run edited the build.
  const compressed = project.files.filter(file => file.mediaType === 'image/ktx2');
  let checkedKtx2;
  if (compressed.length || proof.ktx2 || proof.browserFiles.includes('basis/basis_transcoder.wasm')) {
    const invalid = () => refuse('MIGRATE_VERIFY_KTX2', 'Rebuild to restore the KTX2 pages and Basis Universal files.');
    if (
      !compressed.length ||
      !supportsLegacyKtx2(proof.target.version) ||
      !isDeepStrictEqual(client?.resources, proof.original?.resources)
    )
      invalid();
    const runtime = basisFiles();
    const images = [];
    try {
      for (const file of compressed) {
        const bytes = readProjectFile(root, 'web/' + file.path).bytes;
        const info = inspectLegacyKtx2(
          bytes,
          { file: { destinationPath: file.path }, imageFile: true },
          proof.target.version
        );
        if (!info || info.sha256 !== file.sha256) invalid();
        images.push(info);
      }
      for (const file of runtime)
        if (readProjectFile(root, 'web/' + file.key).identity.sha256 !== file.sha256) invalid();
    } catch {
      invalid();
    }
    const expected = ktx2Record(images, runtime);
    checkedKtx2 = [...expected.files, ...images];
    const listed = new Set(proof.browserFiles);
    if (!isDeepStrictEqual(proof.ktx2, expected) || checkedKtx2.some(file => !listed.has(file.path))) invalid();
  }
  const bindings = proof.original?.bones?.map(({ descriptor: _descriptor, ...binding }) => binding) ?? [];
  const plans = bindings.filter(b => b.playback?.mode === 'bones7');
  if (plans.length || proof.bones7 || client?.bones?.some(b => b.playback?.mode === 'bones7')) {
    if (!isDeepStrictEqual(client?.bones, bindings) || !isDeepStrictEqual(client?.resources, proof.original?.resources))
      refuse('MIGRATE_VERIFY_BONES', 'The converted RES bindings changed. Rebuild before verification.');
    const files = proof.bones7?.files;
    const expected = new Set([
      ...bonesRuntimePaths(),
      ...bonesResourcePaths(bindings, proof.original.resources),
      ...plans.flatMap(({ playback: p }) => [p.document, p.atlas, p.page])
    ]);
    if (
      !plans.length ||
      !Array.isArray(files) ||
      files.length !== expected.size ||
      plans.some(b => b.playback.version !== proof.bones7.version) ||
      files.some(
        file =>
          !expected.delete(file.path) ||
          !proof.browserFiles.includes(file.path) ||
          readProjectFile(root, 'web/' + file.path).identity.sha256 !== file.sha256
      )
    )
      refuse(
        'MIGRATE_VERIFY_BONES',
        'Rebuild the converted project to restore its Bones player, skeleton, atlas and page before verification.'
      );
  }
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
  const visual = options.old
    ? compareMigrationPictures(
        out,
        oldSummary.checks.played?.pictures ?? [],
        next.verification?.checks.played?.pictures ?? [],
        threshold === undefined ? undefined : Number(threshold)
      )
    : undefined;
  // Verify what the browser actually ran, even if the old game or its scenario
  // changed a generated resource after the initial validation.
  if (plans.length) {
    const staged = new Map(next.artifact.files.map(f => [f.path, f.sha256]));
    if (proof.bones7.files.some(f => staged.get(f.path) !== f.sha256) || staged.get('project.json') !== projectHash)
      refuse('MIGRATE_VERIFY_BONES', 'The staged Bones files or bindings changed before playtesting.');
  }
  if (checkedKtx2) {
    const staged = new Map(next.artifact.files.map(f => [f.path, f.sha256]));
    if (checkedKtx2.some(f => staged.get(f.path) !== f.sha256) || staged.get('project.json') !== projectHash)
      refuse('MIGRATE_VERIFY_KTX2', 'The staged KTX2 files or bindings changed before playtesting.');
  }
  const matchingEngine = next.artifact.files.some(
    file => file.path === 'egret2d.mjs' && file.sha256 === proof.target.sha256
  );
  const verdict = {
    schemaVersion: 1,
    target: proof.target,
    ...(plans.length ? { bones7: { version: proof.bones7.version, verifiedFiles: proof.bones7.files.length } } : {}),
    ...(checkedKtx2 ? { ktx2: { images: compressed.length, verifiedFiles: checkedKtx2.length } } : {}),
    ...(visual ? { visual } : {}),
    mode: options.old ? 'side-by-side' : 'converted-only',
    status: oldPassed && matchingEngine && next.status === 'passed' && visual?.passed !== false ? 'passed' : 'failed',
    scenarioSha256: hash(scenarioBytes),
    requiredChecks,
    old: oldSummary,
    new: { artifactSha256: next.artifact.sha256, revision: next.revision, status: next.status }
  };
  fs.writeFileSync(path.join(out, 'comparison.json'), json(verdict));
  return verdict;
}

async function inspectOrConvert(command, values) {
  if (command === 'compatibility')
    return compatibilityReport({ symbol: values.symbol, sourceVersion: values['source-version'] });
  if (command === 'doctor') return runDoctor({ cwd: values.cwd, engine: values.engine });
  if (command === 'gap-report') {
    return runGapReport({
      typescript: values.typescript,
      source: values.source,
      allowLegacySrgb: Boolean(values['allow-legacy-srgb']),
      autoSourceOrder: Boolean(values['auto-source-order']),
      sources: values['source-order'] && readJSON(values['source-order']),
      resources: values.resources,
      extraAssets: values['extra-assets'] && readJSON(values['extra-assets']),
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
      typescript: values.typescript,
      strictApi: Boolean(values['strict-api']),
      source: values.source,
      out: values.out,
      esbuild: await moduleAt(esbuildPath),
      engine: values.engine,
      engineVersion: values['engine-version'],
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
  if (command === 'port') {
    if (values.backend !== undefined && !['auto', 'webgpu', 'webgl2'].includes(values.backend))
      refuse('MIGRATE_ARGUMENTS', '--backend is auto, webgpu or webgl2.');
    return portProject({
      source: values.source,
      out: values.out,
      release: Boolean(values.release),
      page: values.page,
      classicModules: values['classic-modules'],
      engine: values.engine,
      backend: values.backend,
      typescript: values.typescript,
      esbuild: values.esbuild
    });
  }
  if (['compare', 'study', 'review'].includes(command)) {
    const number = (name, low, high) => {
      if (values[name] === undefined) return undefined;
      const value = Number(values[name]);
      if (!(value >= low && value <= high))
        refuse('MIGRATE_ARGUMENTS', `--${name} is a number from ${low} to ${high}.`);
      return value;
    };
    const played = {
      ...values,
      headed: Boolean(values.headed),
      online: Boolean(values.online),
      confined: Boolean(values.confined),
      turns: number('turns', 1, 500),
      density: number('density', 0.5, 4),
      seed: number('seed', 0, 4294967295),
      seconds: number('seconds', 5, 3600),
      explore: number('explore', 10, 3600),
      // What a command says goes to the output, how far it is does not.
      tell: line => process.stderr.write(line + '\n')
    };
    if (command === 'review') return reviewSummary(await reviewRewrite(played));
    return command === 'compare'
      ? comparePort(played)
      : studyProject({ ...played, classicModules: values['classic-modules'] });
  }
  if (command === 'auto') return runAuto(values);
  if (command === 'guard') return runGuard(values);
  if (command === 'web') return runWeb(values);
  if (command === 'rewrite') return rewriteProject(values);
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
      typescript: values.typescript,
      strictApi: Boolean(values['strict-api']),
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
    typescript: values.typescript,
    source: path.resolve(values.source),
    profile,
    autoSourceOrder: Boolean(values['auto-source-order']),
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
      targetHost: values['target-host'],
      engine: values.engine,
      published: values.published,
      prepared: values.prepared,
      launch: values['android-run'],
      compiler: values.compiler,
      compilerSha256: values['compiler-sha256']
    });
  const bundle = discoverEngineBundle(values.engine && path.resolve(values.engine), config.source);
  const enginePath = bundle?.path;
  const engineVersion = values['engine-version'] ?? bundle?.version;
  if (!enginePath) refuse('MIGRATE_ARGUMENTS', engineInstallHint(values.engine));
  if (!engineVersion) refuse('MIGRATE_ARGUMENTS', 'Supply --engine-version <7.x.y> for an unmarked browser bundle.');
  const esbuildPath = resolveEsbuildPath(values.esbuild, config.source);
  const upgrade = values.preset !== undefined ? buildUpgradeProfile({ preset: values.preset }) : undefined;
  return convertProject({
    ...config,
    allowLegacySrgb: Boolean(values['allow-legacy-srgb']),
    out: values.out,
    engine: enginePath,
    engineVersion,
    expectedEngineSha256: bundle.sha256,
    strictApi: Boolean(values['strict-api']),
    projectId: values['project-id'],
    socketUrl: values['socket-url'],
    movieAtlases: values['movie-atlases'] && readJSON(values['movie-atlases']),
    esbuild: await moduleAt(esbuildPath),
    upgrade,
    transaction: values.transaction ? fs.readFileSync(values.transaction, 'utf8') : undefined
  });
}

const commands = {
  auto: {
    need: [],
    extra: [
      ...['source', 'out', 'run', 'agent', 'model', 'effort', 'codex-sandbox', 'workers', 'explore', 'steps'],
      ...['note', 'until', 'port'],
      ...['id', 'title', 'language', 'view', 'density', 'storage', 'query', 'seed', 'turns', 'page', 'old', 'backend'],
      ...['open-data-context', 'classic-modules', 'engine', 'wing', 'typescript', 'esbuild', 'playwright'],
      'executable'
    ],
    several: ['agent', 'model', 'steps', 'note', 'query'],
    booleans: ['show', 'stay', 'no-judge', 'judge', 'no-scout', 'scout', 'no-open', 'online', 'without-3d']
  },
  guard: {
    need: [],
    extra: [
      ...['project', 'from', 'out', 'steps', 'query', 'storage', 'seed', 'view', 'density', 'language', 'backend'],
      ...['seconds', 'wing', 'playwright', 'executable']
    ],
    several: ['steps', 'query'],
    booleans: ['keep', 'no-open', 'online']
  },
  web: { need: [], extra: ['project', 'out', 'wing'] },
  compare: {
    need: ['ported', 'out'],
    extra: [
      ...['old', 'steps', 'turns', 'view', 'density', 'language', 'query', 'storage', 'backend', 'seed', 'seconds'],
      ...['raster', 'playwright', 'executable']
    ],
    several: ['query'],
    booleans: ['headed', 'online']
  },
  study: {
    need: ['source', 'out'],
    extra: [
      ...[
        'old',
        'steps',
        'explore',
        'turns',
        'view',
        'density',
        'language',
        'query',
        'storage',
        'seed',
        'seconds',
        'page'
      ],
      ...['classic-modules', 'engine', 'typescript', 'esbuild', 'playwright', 'executable', 'live']
    ],
    several: ['query', 'steps'],
    booleans: ['headed', 'online', 'confined']
  },
  rewrite: {
    need: ['source', 'study', 'out'],
    extra: ['id', 'title', 'language', 'notes', 'old', 'open-data-context', 'typescript', 'playwright', 'executable']
  },
  review: {
    need: ['study', 'game', 'out'],
    extra: [
      ...['project', 'steps', 'old', 'view', 'density', 'backend', 'language', 'query', 'storage', 'seed', 'seconds'],
      ...['engine', 'playwright', 'executable', 'live']
    ],
    several: ['query', 'steps'],
    booleans: ['headed', 'online', 'confined', 'no-shaders', 'turned']
  },
  port: {
    need: ['source', 'out'],
    extra: ['page', 'classic-modules', 'engine', 'backend', 'typescript', 'esbuild'],
    booleans: ['release']
  },
  compatibility: { need: [], extra: ['symbol', 'source-version'] },
  doctor: {
    need: [],
    extra: ['cwd', 'engine']
  },
  'gap-report': {
    need: ['source'],
    extra: ['typescript', 'source-order', 'resources', 'extra-assets', 'theme', 'bones', 'max-sources'],
    booleans: ['merge-manifests', 'auto-bones', 'auto-source-order', 'allow-legacy-srgb']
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
      'target-host',
      'engine',
      'typescript',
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
    booleans: ['merge-manifests', 'auto-bones', 'auto-source-order']
  },
  convert: {
    need: ['source', 'out'],
    extra: [
      'typescript',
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
    booleans: ['merge-manifests', 'auto-bones', 'strict-api', 'auto-source-order', 'allow-legacy-srgb']
  },
  upgrade: {
    need: ['source', 'out'],
    extra: [
      'typescript',
      'engine',
      'engine-version',
      'preset',
      'esbuild',
      'backend',
      'pixel-ratio',
      'sampling',
      'pad-hit-area'
    ],
    booleans: ['strict-api', 'whole-scale', 'semantics', 'no-semantics', 'stats']
  },
  rebuild: { need: ['source', 'out'], extra: ['typescript', 'esbuild', 'transaction'], booleans: ['strict-api'] },
  verify: { need: ['converted', 'scenario', 'out'], extra: ['old', 'max-changed', 'playwright', 'executable'] },
  preview: { need: ['run', 'address'], extra: ['qr-module'] },
  skill: { need: [], extra: ['out'] }
};

/** The line of the usage text that gives the options of one command. */
/** What most people need, before the list of all commands. */
const inShort = chinese =>
  chinese
    ? `把白鹭 5 和 Cocos Creator 3.8 的游戏带到白鹭 7。

多数游戏只要一条命令。在旧工程的文件夹里运行：
  ${calledAs()} auto

它的选项用 \`${calledAs()} auto --help\` 查看。下面是全部命令：
`
    : `Brings games of Egret 5 and of Cocos Creator 3.8 to Egret 7.

Most games need one command, run in the folder of the old project:
  ${calledAs()} auto

\`${calledAs()} auto --help\` tells its options. These are all the commands:
`;
const usageOf = command => usage.split('\n').find(one => one.startsWith(`egret-migrate ${command} `));

export async function runCli([command, ...args]) {
  if (!command || command === '--help' || command === '-h') {
    console.log(`${inShort(speaksChinese())}\n${usage}`);
    return;
  }
  if (command === '--version' || command === '-v') {
    if (args.length > 0) refuse('MIGRATE_ARGUMENTS', `${command} stands alone: it takes nothing after it.`);
    console.log(MIGRATE_CLI_VERSION);
    return;
  }
  const syntax = Object.hasOwn(commands, command) && commands[command];
  if (!syntax)
    throw Object.assign(
      new Error(
        `There is no command ${JSON.stringify(command)}. The commands are ${Object.keys(commands).join(', ')}. \`egret-migrate <command> --help\` gives the options of one.`
      ),
      {
        ...{ code: 'MIGRATE_ARGUMENTS', isForPeople: true },
        chinese: `没有 ${command} 这条命令。多数游戏只要一条：egret-migrate auto。不带参数运行 egret-migrate，可以看到全部命令。`
      }
    );
  const forPeople = ['auto', 'guard', 'web'].includes(command);
  if (forPeople && (args.includes('--help') || args.includes('-h'))) {
    const chinese = speaksChinese();
    console.log(
      helpOf(command, chinese, fileURLToPath(new URL(chinese ? './AUTO.zh-CN.md' : './AUTO.md', import.meta.url)))
    );
    return;
  }
  if (args.includes('--help') || args.includes('-h')) {
    const guide = ['study', 'rewrite', 'review'].includes(command)
      ? './REWRITE.md'
      : ['port', 'compare'].includes(command)
        ? './PORT.md'
        : './README.md';
    console.log(`${usageOf(command)}\n\nThe guide explains it: ${fileURLToPath(new URL(guide, import.meta.url))}`);
    return;
  }
  const parse = options => {
    try {
      return parseArgs({ args, options }).values;
    } catch (error) {
      const [option] = /--?[\w-]+/.exec(error.message) ?? [];
      if (error.code?.startsWith('ERR_PARSE_ARGS'))
        error.chinese = `${option ? `${option} 写得不对，或者没有这个选项` : '参数写得不对'}。用 --help 查看全部选项。`;
      throw error;
    }
  };
  const values = parse(
    Object.fromEntries([
      ...[...syntax.need, ...syntax.extra].map(name => [
        name,
        { type: 'string', multiple: syntax.several?.includes(name) === true }
      ]),
      ...(syntax.booleans ?? []).map(name => [name, { type: 'boolean' }])
    ])
  );
  const missing = syntax.need.filter(key => !values[key]).map(key => `--${key}`);
  if (missing.length)
    refuse('MIGRATE_ARGUMENTS', `\`${command}\` also needs ${missing.join(' and ')}. Usage: ${usageOf(command)}`);
  if (command === 'skill') {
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
  let report;
  try {
    report = command === 'verify' ? await verifyMigration(values) : await inspectOrConvert(command, values);
  } catch (error) {
    // `convert` turns the code itself into code of Egret 7, and so takes only what it knows. The other two ways read
    // every project: one makes a project of Egret 7 of it, and the other keeps it as it is.
    if (['convert', 'inspect', 'gap-report'].includes(command) && error.code !== 'MIGRATE_ARGUMENTS')
      error.next = `Run \`egret-migrate auto --source ${values.source} --out <new-folder>\` to have the game rewritten: it becomes a project of Egret 7 that Wing opens and edits. To have the game run on Egret 7 with its own code, skins, resources and modules, run \`egret-migrate port --source ${values.source} --out <new-folder>\`.`;
    throw error;
  }
  // Somebody at a terminal was told in words.
  if (!(forPeople && process.stdout.isTTY && process.stderr.isTTY)) console.log(json(report));
  // A migration ends with an error while something of it is left. A comparison ends with an error unless both sides look the same, a review also while the ledger is not filled in,
  // and a study if the original could not be played.
  const passes = {
    compare: () => ['same', 'close'].includes(report.status),
    review: () => report.status !== 'different' && report.ledger.status === 'complete',
    study: () => report.status === 'studied',
    // Whoever only looks at a migration is no less done when there is work left in it.
    auto: () => values.show || ['finished', 'planned'].includes(report.status),
    guard: () => ['same', 'close', 'kept'].includes(report.status)
  };
  if (!(passes[command]?.() ?? report.status !== 'failed')) process.exitCode = 1;
}
