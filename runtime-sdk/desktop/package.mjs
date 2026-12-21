// SPDX-License-Identifier: Apache-2.0
// Assemble a game for players in one new folder: the desktop host under the
// game's name, its prepared scene, the native libraries a Windows build may
// ship, and one file of third-party notices that holds the host's notices and
// the license files of those libraries. On macOS the folder holds an
// application bundle. A scene prepared with an icon gives it to the Windows
// executable or the bundle, and a Windows executable is made a program of the
// windows subsystem, so that no console opens beside the game.
// egret-package.json records what went in, with sizes and SHA-256 digests.
import {createHash} from 'node:crypto';
import {
  chmodSync, closeSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync,
  readSync, renameSync, rmSync, statSync, writeFileSync
} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {icnsFile, icoFile, readIcon} from './icons.mjs';
import {iconGroupOf, refuseSigned, setChecksum, setSubsystem, subsystemOf, withIcon} from './pe.mjs';

export const PLATFORMS = Object.freeze(['windows', 'macos', 'linux']);

/**
 * The libraries a Windows build may ship beside the host. Each comes from a
 * folder of its own that holds its license files too.
 */
export const WINDOWS_COMPONENTS = Object.freeze({
  dxc: {required: ['dxcompiler.dll'], optional: ['dxil.dll'], role: 'The DirectX Shader Compiler for Direct3D 12'},
  angle: {required: ['libEGL.dll', 'libGLESv2.dll'], optional: [], role: 'ANGLE for the GL compatibility tier'}
});

const LICENSE_FILE = /^(licen[cs]e|copying|notice|third[-_ ]?party|credits)/i;
const NOTICES_FILE = 'licenses/egret-desktop-third-party.txt';
/** The file of a bundle's icon in Contents/Resources, which Info.plist names without its extension. */
const BUNDLE_ICON = 'AppIcon';
const ICON_NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,59}\.png$/;

/**
 * A license file as text: UTF-8, with or without a byte order mark, or
 * UTF-16 with one. Line ends become LF; nothing else changes.
 */
export function licenseText(bytes, name) {
  const utf16 = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
  if (utf16 && bytes.length % 2) throw Error(`${name} is neither UTF-8 nor UTF-16 text`);
  let text;
  if (utf16 && bytes[0] === 0xff) text = bytes.subarray(2).toString('utf16le');
  else if (utf16) text = Buffer.from(bytes.subarray(2)).swap16().toString('utf16le');
  else
    try {
      text = new TextDecoder('utf-8', {fatal: true}).decode(bytes);
    } catch {
      throw Error(`${name} is neither UTF-8 nor UTF-16 text`);
    }
  return text.replace(/\r\n?/g, '\n');
}

/**
 * The part of the notices file that gives the libraries a package carries
 * beside the host: each with its files and the license files of the folder it
 * came from, whose texts follow it as they came.
 */
export function componentNotices(shipped) {
  const lines = ['Libraries shipped beside the host', '',
    'The package carries these libraries beside the host. Each is listed with its files, and the license files of the',
    'folder it came from follow it, each under its name.', ''];
  for (const item of shipped) {
    lines.push(`${item.name}: ${item.role}`, `  Files: ${item.files.map(file => file.name).join(', ')}`,
      `  License files: ${item.licenses.join(', ')}`, '');
    for (const {name, text} of item.texts)
      lines.push(`--- ${item.name}: ${name} ---`, text.replace(/^(?:[ \t]*\n)+/, '').trimEnd(), '');
  }
  return lines.join('\n');
}

/** The platform an executable was built for, read from its first bytes, or null. */
export function platformOf(bytes) {
  if (bytes.length < 4) return null;
  if (bytes[0] === 0x4d && bytes[1] === 0x5a) return 'windows';
  if (bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) return 'linux';
  const little = bytes.readUInt32LE(0);
  if (little === 0xfeedfacf || little === 0xfeedface || bytes.readUInt32BE(0) === 0xcafebabe) return 'macos';
  return null;
}

/** Refuse a name that some system cannot give a file or a bundle. */
export function checkName(name) {
  if (typeof name !== 'string' || !/^[^<>:"/\\|?*\p{Cc}]{1,64}$/u.test(name) || /^[\s.]|[\s.]$/u.test(name) ||
      /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name))
    throw Error(`The game's file name must be 1 to 64 characters that every system allows in a file name: ${JSON.stringify(name)}`);
  return name;
}

function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

function firstBytes(file) {
  const handle = openSync(file, 'r');
  try {
    const bytes = Buffer.alloc(4);
    readSync(handle, bytes, 0, 4, 0);
    return bytes;
  } finally {
    closeSync(handle);
  }
}

/** Every file under `dir`, by its path relative to it with forward slashes, sorted. */
function filesUnder(dir, prefix = '') {
  return readdirSync(dir, {withFileTypes: true}).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .flatMap(entry => {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) return filesUnder(path.join(dir, entry.name), relative);
      if (entry.isFile()) return [relative];
      throw Error(`The scene may hold only files and folders: ${relative}`);
    });
}

/** The scene's size and a digest over its files' paths and contents. */
function sceneDigest(dir) {
  const files = filesUnder(dir);
  const digest = createHash('sha256');
  let bytes = 0;
  for (const file of files) {
    const full = path.join(dir, file);
    bytes += statSync(full).size;
    digest.update(`${file}\n${sha256(full)}\n`);
  }
  return {files: files.length, bytes, sha256: digest.digest('hex')};
}

function plistString(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/** The Info.plist of a macOS bundle. */
export function infoPlist({name, title, bundleId, version, icon = null}) {
  const entries = [
    ['CFBundleDevelopmentRegion', 'en'], ['CFBundleDisplayName', title], ['CFBundleExecutable', name],
    ...(icon ? [['CFBundleIconFile', icon]] : []),
    ['CFBundleIdentifier', bundleId], ['CFBundleInfoDictionaryVersion', '6.0'], ['CFBundleName', name],
    ['CFBundlePackageType', 'APPL'], ['CFBundleShortVersionString', version], ['CFBundleVersion', version],
    ['LSApplicationCategoryType', 'public.app-category.games'], ['LSMinimumSystemVersion', '11.0']
  ];
  return ['<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">', '<dict>',
    ...entries.flatMap(([key, value]) => [`  <key>${key}</key>`, `  <string>${plistString(value)}</string>`]),
    '  <key>NSHighResolutionCapable</key>', '  <true/>', '</dict>', '</plist>', ''].join('\n');
}

/** The Status line of host notices written by notices.mjs, or null. */
export function noticesStatus(text) {
  return /^Status: (.+)$/m.exec(text)?.[1] ?? null;
}

/**
 * Assemble the package. `components` maps a name of WINDOWS_COMPONENTS to
 * its folder; a component goes in with all of its required files, and the
 * texts of every license file of its folder go into the notices file, or the
 * package is refused.
 */
const RENAME_ATTEMPTS = 10;
const RENAME_PAUSE_MS = 20;

const pauseFor = ms => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * Moves the finished folder to its destination. On Windows a scanner that holds a file just written fails the
 * rename with EPERM, EACCES or EBUSY for a moment; there it is tried again, for about a second in all, as
 * tools/lib/owned-files.mjs does, before the failure is given. `rename`, `platform` and `pause` are for tests.
 */
export function moveFolder(from, to, {rename = renameSync, platform = process.platform, pause = pauseFor} = {}) {
  for (let attempt = 1; ; attempt++)
    try {
      return rename(from, to);
    } catch (error) {
      if (platform !== 'win32' || attempt >= RENAME_ATTEMPTS || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code))
        throw error;
      pause(RENAME_PAUSE_MS * attempt);
    }
}

export function packageGame({scene, host, out, name, notices = null, components = {}, version = '1.0.0', platform = null,
  console: keepConsole = false}) {
  checkName(name);
  if (!/^\d{1,5}(\.\d{1,5}){0,3}$/.test(version)) throw Error(`The version must be one to four numbers joined by dots: ${version}`);
  const sceneFile = JSON.parse(readFileSync(path.join(scene, 'desktop-scene.json'), 'utf8'));
  if (!existsSync(path.join(scene, 'scene.js'))) throw Error('The scene has no scene.js: prepare it with prepare.mjs');
  const detected = platformOf(firstBytes(host));
  if (!detected) throw Error('The host is not a Windows, macOS or Linux executable');
  if (platform && platform !== detected) throw Error(`The host was built for ${detected}, not ${platform}`);
  platform = detected;
  const title = sceneFile.title ?? name;
  const id = sceneFile.id ?? null;
  if (platform === 'macos' && !id) throw Error('A macOS bundle needs the scene to be prepared with --id');
  const iconName = sceneFile.icon ?? null;
  if (iconName !== null && (typeof iconName !== 'string' || !ICON_NAME.test(iconName)))
    throw Error(`The scene names its icon by a file name the host does not take: ${JSON.stringify(iconName)}`);
  const iconBytes = iconName && readFileSync(path.join(scene, iconName));
  const icon = iconName && readIcon(iconBytes, `The scene's icon ${iconName}`);
  for (const [component, dir] of Object.entries(components)) {
    if (!dir) continue;
    if (!WINDOWS_COMPONENTS[component]) throw Error(`Unknown component: ${component}`);
    if (platform !== 'windows') throw Error(`Only a Windows package carries ${component}`);
  }
  if (existsSync(out)) throw Error('The package destination already exists');
  mkdirSync(path.dirname(path.resolve(out)), {recursive: true});
  const stage = mkdtempSync(path.join(path.dirname(path.resolve(out)), '.egret-package-'));
  try {
    const bundle = platform === 'macos' ? path.join(stage, `${name}.app`, 'Contents') : null;
    const binDir = bundle ? path.join(bundle, 'MacOS') : stage;
    const dataDir = bundle ? path.join(bundle, 'Resources') : stage;
    mkdirSync(binDir, {recursive: true});
    mkdirSync(dataDir, {recursive: true});
    const executable = platform === 'windows' ? `${name}.exe` : name;
    const program = path.join(binDir, executable);
    const iconRecord = icon
      ? {file: `scene/${iconName}`, edge: icon.width, sha256: createHash('sha256').update(iconBytes).digest('hex')}
      : null;
    if (platform === 'windows' && (icon || !keepConsole)) {
      // The package's copy of the host takes the icon and the subsystem.
      let bytes = readFileSync(host);
      refuseSigned(bytes);
      if (icon) bytes = withIcon(bytes, icoFile(icon));
      if (!keepConsole) setSubsystem(bytes, 'windows');
      setChecksum(bytes);
      writeFileSync(program, bytes);
      if (icon) iconRecord.executable = iconGroupOf(bytes);
    } else copyFileSync(host, program);
    if (platform !== 'windows') chmodSync(program, 0o755);
    if (bundle && icon) {
      writeFileSync(path.join(dataDir, `${BUNDLE_ICON}.icns`), icnsFile(icon));
      iconRecord.bundle = `Contents/Resources/${BUNDLE_ICON}.icns`;
    }
    cpSync(scene, path.join(dataDir, 'scene'), {recursive: true, errorOnExist: true, force: false});
    const shipped = [];
    for (const [component, dir] of Object.entries(components)) {
      if (!dir) continue;
      const {required, optional, role} = WINDOWS_COMPONENTS[component];
      const present = readdirSync(dir).filter(file => statSync(path.join(dir, file)).isFile());
      const lacking = required.filter(file => !present.includes(file));
      if (lacking.length) throw Error(`${role} needs ${lacking.join(' and ')} in its folder`);
      const licenseFiles = present.filter(file => LICENSE_FILE.test(file)).sort();
      if (!licenseFiles.length) throw Error(`${role} cannot ship without its license files in its folder`);
      shipped.push({name: component, role,
        files: [...required, ...optional.filter(file => present.includes(file))].map(file => {
          copyFileSync(path.join(dir, file), path.join(binDir, file));
          return {name: file, bytes: statSync(path.join(dir, file)).size, sha256: sha256(path.join(dir, file))};
        }),
        licenses: licenseFiles,
        texts: licenseFiles.map(file => ({name: file, text: licenseText(readFileSync(path.join(dir, file)), file)}))});
    }
    // One notices file holds the host's notices and the license files of the libraries beside it.
    const parts = [];
    let noticesRecord = null;
    if (notices) {
      const text = readFileSync(notices, 'utf8');
      const status = noticesStatus(text);
      parts.push(text.trimEnd());
      noticesRecord = {file: NOTICES_FILE, complete: status === 'complete', status};
    }
    if (shipped.length) parts.push(componentNotices(shipped).trimEnd());
    if (parts.length) {
      mkdirSync(path.join(dataDir, 'licenses'));
      writeFileSync(path.join(dataDir, NOTICES_FILE), parts.join('\n\n\n') + '\n');
    }
    if (bundle)
      writeFileSync(path.join(bundle, 'Info.plist'),
        infoPlist({name, title, bundleId: id, version, icon: icon ? BUNDLE_ICON : null}));
    const programBytes = readFileSync(program);
    const record = {
      schemaVersion: 1, platform, name, title, id, version,
      executable: bundle ? `${name}.app/Contents/MacOS/${name}` : executable,
      host: {bytes: statSync(host).size, sha256: sha256(host)},
      // The executable as it is in the package: with its icon, and on Windows with its subsystem.
      executableFile: {bytes: programBytes.length, sha256: createHash('sha256').update(programBytes).digest('hex'),
        ...(platform === 'windows' && {subsystem: subsystemOf(programBytes)})},
      icon: iconRecord,
      scene: sceneDigest(scene),
      components: shipped.map(({texts, ...item}) => item),
      notices: noticesRecord
    };
    writeFileSync(path.join(stage, 'egret-package.json'), JSON.stringify(record, null, 2) + '\n');
    moveFolder(stage, out);
    return record;
  } catch (error) {
    rmSync(stage, {recursive: true, force: true, maxRetries: 3});
    throw error;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const {values} = parseArgs({options: {
    scene: {type: 'string'}, host: {type: 'string'}, out: {type: 'string'}, name: {type: 'string'},
    notices: {type: 'string'}, 'dxc-dir': {type: 'string'}, 'angle-dir': {type: 'string'}, version: {type: 'string'},
    platform: {type: 'string'}, console: {type: 'boolean', default: false}
  }});
  if (!values.scene || !values.host || !values.out || !values.name)
    throw Error('Supply --scene <prepared scene> --host <egret-desktop> --out <new folder> --name <file name> ' +
      '[--notices <file>] [--dxc-dir <dir>] [--angle-dir <dir>] [--version 1.0.0] [--platform windows|macos|linux] ' +
      '[--console]');
  if (values.platform && !PLATFORMS.includes(values.platform)) throw Error(`Unknown platform: ${values.platform}`);
  const record = packageGame({scene: values.scene, host: values.host, out: values.out, name: values.name,
    notices: values.notices ?? null, components: {dxc: values['dxc-dir'], angle: values['angle-dir']},
    version: values.version ?? '1.0.0', platform: values.platform ?? null, console: values.console});
  console.log(JSON.stringify(record));
}
