// SPDX-License-Identifier: Apache-2.0
// Stage the packages of a game, made by package.mjs, as one Steam build: a new
// folder laid out as the ContentBuilder of the Steamworks SDK. scripts/ holds
// the app build script that steamcmd runs, content/<depot>/ a copy of the
// package each depot ships, and output/ takes the build's logs and cache.
// Every package is checked first: it must be unchanged since it was packaged,
// apart from a signature added to its executable afterwards, carry complete
// notices and have the identifier that names the folder of its saves.
// steam-build.json records what each depot holds and what Steamworks needs to
// know of it: the launch option, what the executable needs from the player's
// system, and where Steam Auto-Cloud finds the saves. --upload runs steamcmd,
// which asks for the account's password and Steam Guard code itself: this
// script never takes a password.
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {
  chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync
} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {moveFolder, PLATFORMS} from './package.mjs';
import {importsOf, isSigned, peLayout, subsystemOf} from './pe.mjs';

const MAX_ID = 0xffffffff;
const ACCOUNT = /^[A-Za-z0-9_]{3,64}$/;
const BRANCH = /^[A-Za-z0-9._-]{1,64}$/;
/** The identifiers prepare.mjs --id takes. */
const GAME_ID = /^(?!\.)(?!.*\.\.)[A-Za-z0-9._-]{1,128}$/;
/** Files that file managers leave in the folders they show, which no depot ships. */
const SYSTEM_FILES = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini']);
/** The libraries of the Visual C++ runtime, which Windows does not include. */
const VISUAL_CPP = /^(vcruntime|msvcp|concrt|vccorlib|vcomp)\d+(_\w+)?\.dll$/i;
const SYSTEMS = {win32: 'windows', darwin: 'macos'};

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/** An app or depot ID as Steamworks gives it. */
export function steamId(value, what) {
  const text = String(value);
  if (!/^[1-9]\d{0,9}$/.test(text) || Number(text) > MAX_ID)
    throw Error(`The ${what} ID must be a number from 1 to ${MAX_ID}, as Steamworks gives it: ${JSON.stringify(value)}`);
  return text;
}

/** Text that a build script holds between quotes as it is. */
function scriptText(value, what) {
  if (typeof value !== 'string' || !/^[^"\\\p{Cc}]{1,200}$/u.test(value))
    throw Error(`The ${what} must be 1 to 200 characters without quotes, backslashes or control characters`);
  return value;
}

/** A path inside a package, as egret-package.json gives it. */
const inside = value => typeof value === 'string' && value !== '' && !path.isAbsolute(value) &&
  !value.split(/[\\/]/).includes('..');

/**
 * Every file under `dir` by its path relative to it with forward slashes,
 * sorted. The files of SYSTEM_FILES go to `skipped`; anything that is neither
 * a file nor a folder, such as a link, is refused.
 */
function filesOf(dir, label, skipped, prefix = '') {
  const files = [];
  for (const entry of readdirSync(dir, {withFileTypes: true}).sort(byName)) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...filesOf(path.join(dir, entry.name), label, skipped, relative));
    else if (!entry.isFile()) throw Error(`${label} may hold only files and folders, and ${relative} is neither`);
    else if (SYSTEM_FILES.has(entry.name)) skipped.push(relative);
    else files.push(relative);
  }
  return files;
}

/** A digest over files' paths and contents, as package.mjs gives the scene's. */
function digestOf(dir, files) {
  const digest = createHash('sha256');
  for (const file of files) digest.update(`${file}\n${sha256(readFileSync(path.join(dir, file)))}\n`);
  return digest.digest('hex');
}

/**
 * The libraries a 64-bit little-endian ELF executable names as needed, and the
 * newest glibc version among the symbol versions it requires; null for any
 * other file.
 */
export function elfNeeds(bytes) {
  try {
    if (bytes.length < 64 || bytes.readUInt32BE(0) !== 0x7f454c46 || bytes[4] !== 2 || bytes[5] !== 1) return null;
    const offset = Number(bytes.readBigUInt64LE(0x28)), size = bytes.readUInt16LE(0x3a), count = bytes.readUInt16LE(0x3c);
    if (!offset || size < 64) return null;
    const sections = Array.from({length: count}, (_, index) => {
      const at = offset + index * size;
      return {type: bytes.readUInt32LE(at + 4), offset: Number(bytes.readBigUInt64LE(at + 0x18)),
        size: Number(bytes.readBigUInt64LE(at + 0x20)), link: bytes.readUInt32LE(at + 0x28), info: bytes.readUInt32LE(at + 0x2c)};
    });
    const text = (table, at) => {
      const start = table.offset + at, end = bytes.indexOf(0, start);
      if (end < 0 || end > table.offset + table.size) throw RangeError('string');
      return bytes.toString('latin1', start, end);
    };
    const libraries = [], versions = [];
    for (const section of sections) {
      const strings = sections[section.link];
      if (section.type === 6 && strings)
        // The dynamic section: 16-byte entries, DT_NEEDED (1) naming a library, until DT_NULL.
        for (let at = section.offset; at + 16 <= section.offset + section.size; at += 16) {
          const tag = bytes.readBigUInt64LE(at);
          if (tag === 0n) break;
          if (tag === 1n) libraries.push(text(strings, Number(bytes.readBigUInt64LE(at + 8))));
        }
      if (section.type === 0x6ffffffe && strings)
        // GNU version needs: per library a 16-byte entry, then a 16-byte entry per version, each linked by offsets.
        for (let at = section.offset, entry = 0; entry < section.info; entry++) {
          for (let aux = at + bytes.readUInt32LE(at + 8), left = bytes.readUInt16LE(at + 2); left > 0; left--) {
            versions.push(text(strings, bytes.readUInt32LE(aux + 8)));
            const next = bytes.readUInt32LE(aux + 12);
            if (!next) break;
            aux += next;
          }
          const next = bytes.readUInt32LE(at + 12);
          if (!next) break;
          at += next;
        }
    }
    const newest = versions.map(name => /^GLIBC_(\d+)\.(\d+)(?:\.(\d+))?$/.exec(name)).filter(Boolean)
      .map(match => match.slice(1).filter(Boolean).map(Number))
      .sort((a, b) => a[0] - b[0] || a[1] - b[1] || (a[2] ?? 0) - (b[2] ?? 0)).at(-1);
    return {libraries, glibc: newest ? newest.join('.') : null};
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

/** The processors an executable runs on: x64, arm64, x86 or unknown, one for each image a macOS file holds. */
export function architecturesOf(platform, bytes) {
  if (platform === 'windows') return [{0x8664: 'x64', 0xaa64: 'arm64', 0x14c: 'x86'}[bytes.readUInt16LE(peLayout(bytes).pe + 4)] ?? 'unknown'];
  if (platform === 'linux') return [{62: 'x64', 183: 'arm64'}[bytes.readUInt16LE(18)] ?? 'unknown'];
  const cpu = type => ({0x01000007: 'x64', 0x0100000c: 'arm64'})[type] ?? 'unknown';
  if (bytes.readUInt32BE(0) === 0xcafebabe) {
    const count = bytes.readUInt32BE(4);
    if (count < 1 || count > 8 || 8 + count * 20 > bytes.length) return ['unknown'];
    return Array.from({length: count}, (_, index) => cpu(bytes.readUInt32BE(8 + index * 20)));
  }
  return [cpu(bytes.readUInt32LE(4))];
}

/** Where Steam Auto-Cloud finds the saves the host keeps under the game's identifier. */
export function cloudSettings(id) {
  return {
    rootPath: {root: 'WinAppDataRoaming', subdirectory: `Egret/${id}/saves`, pattern: '*', recursive: true,
      os: '[Cross-Platform]'},
    rootOverrides: [
      {originalRoot: 'WinAppDataRoaming', os: 'macOS', newRoot: 'MacAppSupport'},
      {originalRoot: 'WinAppDataRoaming', os: 'Linux', newRoot: 'LinuxXdgDataHome'}
    ]
  };
}

/**
 * Read and check a package that package.mjs made, given as its folder or as
 * the folder Wing wrote it in. Refused unless it is unchanged since it was
 * packaged, apart from a signature added to its executable, carries complete
 * notices and has an identifier.
 */
export function readPackage(folder) {
  let dir = path.resolve(folder);
  const wing = path.join(dir, 'wing-build.json');
  if (!existsSync(path.join(dir, 'egret-package.json')) && existsSync(wing)) {
    const file = JSON.parse(readFileSync(wing, 'utf8')).file;
    if (inside(file)) dir = path.join(dir, file);
  }
  const recordFile = path.join(dir, 'egret-package.json');
  if (!existsSync(recordFile)) throw Error(`${folder} holds no egret-package.json: give the folder that package.mjs or Wing made`);
  const record = JSON.parse(readFileSync(recordFile, 'utf8'));
  if (record.schemaVersion !== 1 || !PLATFORMS.includes(record.platform) || !inside(record.executable) ||
      typeof record.scene?.sha256 !== 'string')
    throw Error(`${folder}: egret-package.json is not a package record that this script reads`);
  const label = `The ${record.platform} package of ${record.name}`;
  if (typeof record.id !== 'string' || !GAME_ID.test(record.id))
    throw Error(`${label} has no identifier: prepare its scene with --id, which names the folder its saves are kept in`);
  const bundle = record.platform === 'macos' ? record.executable.split('/')[0] : null;
  if (bundle !== null && !bundle.endsWith('.app')) throw Error(`${label} names no application bundle`);
  const inData = file => (bundle ? `${bundle}/Contents/Resources/${file}` : file);
  const notices = record.notices;
  if (!notices?.complete || !inside(notices.file) || !existsSync(path.join(dir, inData(notices.file))))
    throw Error(`${label} must carry complete third-party notices, and its notices are ` +
      `${notices ? notices.status ?? 'unknown' : 'missing'}: package it with the notices that notices.mjs lists`);
  const skipped = [];
  const files = filesOf(dir, label, skipped);
  const sceneDir = path.join(dir, inData('scene'));
  if (!existsSync(sceneDir) || digestOf(sceneDir, filesOf(sceneDir, label, [])) !== record.scene.sha256)
    throw Error(`${label} has a scene that changed after packaging: package the game again`);
  const executableFile = path.join(dir, record.executable);
  if (!existsSync(executableFile)) throw Error(`${label} has no ${record.executable}`);
  const bytes = readFileSync(executableFile);
  const signature = bundle && path.join(dir, bundle, 'Contents', '_CodeSignature', 'CodeResources');
  let signedAfterPackaging = false;
  if (sha256(bytes) !== (record.executableFile?.sha256 ?? record.host?.sha256)) {
    if (!(record.platform === 'windows' ? isSigned(bytes) : signature !== null && existsSync(signature)))
      throw Error(`${label} has an executable that changed after packaging and carries no signature: package the game again`);
    signedAfterPackaging = true;
  }
  const expected = new Set(['egret-package.json', record.executable, inData(notices.file)]);
  for (const component of record.components ?? [])
    for (const file of component.files ?? []) {
      if (!inside(file.name) || !existsSync(path.join(dir, file.name)) ||
          sha256(readFileSync(path.join(dir, file.name))) !== file.sha256)
        throw Error(`${label} carries ${file.name} of ${component.name} changed or missing since it was packaged`);
      expected.add(file.name);
    }
  if (bundle) {
    expected.add(`${bundle}/Contents/Info.plist`);
    if (inside(record.icon?.bundle)) expected.add(`${bundle}/${record.icon.bundle}`);
  }
  const sealed = file => bundle !== null &&
    (file.startsWith(`${bundle}/Contents/_CodeSignature/`) || file === `${bundle}/Contents/CodeResources`);
  const extraFiles = files.filter(file => !expected.has(file) && !file.startsWith(`${inData('scene')}/`) && !sealed(file));
  const details = {architectures: architecturesOf(record.platform, bytes)};
  const notes = [];
  if (record.platform === 'windows') {
    const imports = importsOf(bytes), runtime = imports.filter(name => VISUAL_CPP.test(name));
    Object.assign(details, {subsystem: subsystemOf(bytes), imports, visualCppRuntime: runtime});
    if (details.subsystem !== 'windows')
      notes.push(`The executable is a program of the ${details.subsystem} subsystem and opens a console beside the game: package it without --console`);
    if (runtime.length)
      notes.push(`The executable needs the Visual C++ runtime (${runtime.join(', ')}), which Windows does not include: ` +
        'select the Visual C++ 2015-2022 redistributable for the app in Steamworks');
  } else if (record.platform === 'linux') {
    const needs = elfNeeds(bytes);
    Object.assign(details, {glibc: needs?.glibc ?? null, libraries: needs?.libraries ?? []});
    if (needs?.glibc) notes.push(`The executable needs glibc ${needs.glibc} or later on the player's system`);
  } else {
    // codesign seals the bundle; an executable linked on Apple silicon carries only the linker's ad hoc signature.
    details.bundleSigned = existsSync(signature);
    if (!details.architectures.includes('x64'))
      notes.push('Only Macs with Apple silicon run the executable: say so in the macOS requirements of the store page');
  }
  if (extraFiles.length) notes.push(`Files that packaging did not make go into the depot too: ${extraFiles.join(', ')}`);
  return {dir, record, files, skipped, extraFiles, signedAfterPackaging, details, notes,
    launch: bundle ?? record.executable};
}

/** The app build script: each depot ships its folder under content/, from the root of the install folder. */
export function appBuildScript({app, desc, preview, branch, depots, system}) {
  const separator = system === 'win32' ? '\\' : '/';
  return ['"AppBuild"', '{', `\t"AppID" "${app}"`, `\t"Desc" "${desc}"`,
    // As in the samples of the Steamworks SDK, relative to this script, which lies in scripts/.
    `\t"ContentRoot" "..${separator}content${separator}"`, `\t"BuildOutput" "..${separator}output${separator}"`,
    ...(preview ? ['\t"Preview" "1"'] : []), ...(branch ? [`\t"SetLive" "${branch}"`] : []),
    '\t"Depots"', '\t{',
    ...depots.flatMap(depot => [`\t\t"${depot}"`, '\t\t{', '\t\t\t"FileMapping"', '\t\t\t{',
      `\t\t\t\t"LocalPath" "${depot}${separator}*"`, '\t\t\t\t"DepotPath" "."', '\t\t\t\t"Recursive" "1"', '\t\t\t}',
      '\t\t}']),
    '\t}', '}', ''].join('\n');
}

/**
 * Stage `depots`, each {depot, folder} of a package, as a build of `app` in the
 * new folder `out`. `branch` names a beta branch the build goes live on;
 * `preview` makes a build that only lists what it would upload. `system`, the
 * system that runs steamcmd, gives the scripts its path separator.
 */
export function stageForSteam({app, depots, out, desc = null, branch = null, preview = false, system = process.platform}) {
  app = steamId(app, 'app');
  if (!Array.isArray(depots) || !depots.length) throw Error('Give each depot with the package it ships');
  if (branch !== null) {
    if (!BRANCH.test(branch) || /^(default|public)$/i.test(branch))
      throw Error('SetLive takes a beta branch of letters, digits, dots, dashes and underscores; only Steamworks ' +
        `sets a build live on the default branch: ${JSON.stringify(branch)}`);
    if (preview) throw Error('A preview build uploads nothing, so it cannot go live on a branch');
  }
  const ids = new Set(), dirs = new Set(), platforms = new Set();
  const items = depots.map(({depot, folder}) => {
    const id = steamId(depot, 'depot');
    if (id === app) throw Error(`Depot ${id} has the ID of the app`);
    if (ids.has(id)) throw Error(`Depot ${id} is given twice`);
    ids.add(id);
    const item = readPackage(folder);
    if (dirs.has(item.dir)) throw Error(`One package is given to two depots: ${folder}`);
    dirs.add(item.dir);
    if (platforms.has(item.record.platform))
      throw Error(`Two depots ship ${item.record.platform} packages, and a build gives each system one depot`);
    platforms.add(item.record.platform);
    if (system === 'win32' && item.record.platform !== 'windows')
      item.notes.push('A copy made on Windows keeps no executable bit: stage and upload macOS and Linux depots on macOS or Linux');
    return {depot: id, ...item};
  });
  const game = items[0].record;
  for (const {record} of items)
    if (record.id !== game.id || record.version !== game.version)
      throw Error(`The packages of one build must be of one game and version: the ${record.platform} package is ` +
        `${record.id} ${record.version}, the ${game.platform} package ${game.id} ${game.version}`);
  desc = scriptText(desc ?? `${game.name} ${game.version} (${items.map(item => item.record.platform).join(', ')})`,
    'description');
  if (existsSync(out)) throw Error('The destination of the build already exists');
  const target = path.resolve(out);
  mkdirSync(path.dirname(target), {recursive: true});
  const stage = mkdtempSync(path.join(path.dirname(target), '.egret-steam-'));
  try {
    const depotsRecord = items.map(item => {
      const into = path.join(stage, 'content', item.depot), digest = createHash('sha256');
      let bytes = 0;
      for (const file of item.files) {
        const from = path.join(item.dir, file), to = path.join(into, file);
        mkdirSync(path.dirname(to), {recursive: true});
        copyFileSync(from, to);
        const data = readFileSync(to);
        bytes += data.length;
        digest.update(`${file}\n${sha256(data)}\n`);
        // The executable of a macOS or Linux package runs only with its executable bit, which an archive may have lost.
        if (system !== 'win32')
          chmodSync(to, (statSync(from).mode & 0o777) | (file === item.record.executable && item.record.platform !== 'windows' ? 0o755 : 0));
      }
      const {record} = item;
      return {depot: item.depot, platform: record.platform, launch: item.launch, content: `content/${item.depot}`,
        files: item.files.length, bytes, sha256: digest.digest('hex'),
        package: {name: record.name, title: record.title, version: record.version, executable: record.executable,
          signedAfterPackaging: item.signedAfterPackaging, notices: record.notices.status},
        ...item.details, extraFiles: item.extraFiles, skippedFiles: item.skipped, notes: item.notes};
    });
    mkdirSync(path.join(stage, 'scripts'));
    mkdirSync(path.join(stage, 'output'));
    const script = `scripts/app_build_${app}.vdf`;
    writeFileSync(path.join(stage, script), appBuildScript({app, desc, preview, branch, system,
      depots: items.map(item => item.depot)}));
    const record = {schemaVersion: 1, app, desc, preview, branch, script, scriptFor: SYSTEMS[system] ?? 'linux',
      game: {id: game.id, name: game.name, title: game.title, version: game.version},
      depots: depotsRecord, cloud: cloudSettings(game.id)};
    writeFileSync(path.join(stage, 'steam-build.json'), JSON.stringify(record, null, 2) + '\n');
    moveFolder(stage, target);
    return record;
  } catch (error) {
    rmSync(stage, {recursive: true, force: true, maxRetries: 3});
    throw error;
  }
}

/** What to set in Steamworks and how to upload, for a build staged in `folder`. */
export function guide(record, folder) {
  const size = bytes => `${(bytes / 1048576).toFixed(1)} MB`;
  const lines = [`Staged ${record.desc} as a build of app ${record.app} in ${folder}` +
    `${record.preview ? ', as a preview that uploads nothing' : ''}${record.branch ? `, to go live on the ${record.branch} branch` : ''}.`, ''];
  for (const depot of record.depots) {
    lines.push(`Depot ${depot.depot}: ${depot.platform} ${depot.architectures.join(' and ')}, ${depot.files} files, ` +
      `${size(depot.bytes)}; launch option ${depot.launch}`);
    for (const note of depot.notes) lines.push(`  - ${note}`);
  }
  const {rootPath, rootOverrides} = record.cloud;
  lines.push('', 'In Steamworks:',
    '  - Give each depot its operating system, and add it to the packages that sell or grant the game.',
    `  - Launch options: ${record.depots.map(depot => `${depot.launch} on ${depot.platform}`).join('; ')}.`,
    `  - Steam Auto-Cloud: root ${rootPath.root}, subdirectory ${rootPath.subdirectory}, pattern ${rootPath.pattern}, ` +
      `recursive, OS ${rootPath.os}; root overrides: ${rootOverrides.map(item => `${item.originalRoot} on ${item.os} ` +
      `becomes ${item.newRoot}`).join(', ')}.`,
    '', 'Upload with steamcmd, which asks for the password and the Steam Guard code itself:',
    `  steamcmd +login <account> +run_app_build "${path.join(folder, record.script)}" +quit`,
    `The build's logs go to ${path.join(folder, 'output')}.`);
  return lines;
}

/** The arguments that make steamcmd sign in as `account` and run the build script `script`. */
export function steamcmdArguments(account, script) {
  if (!ACCOUNT.test(account)) throw Error('A Steam account name is 3 to 64 letters, digits and underscores');
  return ['+login', account, '+run_app_build', script, '+quit'];
}

/** Run steamcmd in the terminal, where it asks for what it needs; its exit status. `spawn` is for tests. */
export function upload({steamcmd = 'steamcmd', account, script, cwd, spawn = spawnSync}) {
  const run = spawn(steamcmd, steamcmdArguments(account, script), {stdio: 'inherit', cwd});
  if (run.error) throw Error(`steamcmd could not be started (${run.error.message}): give its path with --steamcmd`);
  return run.status;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const {values} = parseArgs({options: {
    app: {type: 'string'}, depot: {type: 'string', multiple: true}, out: {type: 'string'}, desc: {type: 'string'},
    branch: {type: 'string'}, preview: {type: 'boolean', default: false}, json: {type: 'boolean', default: false},
    upload: {type: 'boolean', default: false}, login: {type: 'string'}, steamcmd: {type: 'string'}
  }});
  if (!values.app || !values.depot?.length || !values.out)
    throw Error('Supply --app <app ID> --depot <depot ID>=<package folder> [--depot ...] --out <new folder> ' +
      '[--desc <text>] [--branch <beta branch>] [--preview] [--json] [--upload --login <Steam account> [--steamcmd <path>]]');
  if (values.upload && !values.login) throw Error('--upload needs --login with the name of the Steam account that uploads');
  if (values.login) steamcmdArguments(values.login, '');
  const depots = values.depot.map(text => {
    const at = text.indexOf('=');
    if (at < 1 || at === text.length - 1) throw Error(`Give each depot as <depot ID>=<package folder>: ${text}`);
    return {depot: text.slice(0, at), folder: text.slice(at + 1)};
  });
  const record = stageForSteam({app: values.app, depots, out: values.out, desc: values.desc ?? null,
    branch: values.branch ?? null, preview: values.preview});
  const folder = path.resolve(values.out);
  console.log(values.json ? JSON.stringify(record) : guide(record, folder).join('\n'));
  if (values.upload)
    process.exitCode = upload({steamcmd: values.steamcmd ?? 'steamcmd', account: values.login,
      script: path.join(folder, record.script), cwd: path.join(folder, 'scripts')}) ?? 1;
}
