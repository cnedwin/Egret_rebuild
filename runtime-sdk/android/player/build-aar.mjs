// SPDX-License-Identifier: Apache-2.0
// Compile only the embeddable player. Game scripts, an Activity and signing keys belong to the consumer.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

import { selectV8Profile } from './v8-profile.mjs';
import { bundleV8, writeHostFactory } from './bundle-v8.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
const {values} = parseArgs({options: Object.fromEntries(
  ['out','sdk','ndk','jdk','rust-lib','rust-notice','v8-profile','v8-cache','project'].map(key => [key,{type:'string'}]))});
function dir(value, label) {
  if (!value) throw new Error('Missing ' + label);
  return path.resolve(value);
}
const output = dir(values.out, '--out');
const requirements = values.project === undefined ? undefined :
  JSON.parse(readFileSync(path.join(values.project, 'project.json'), 'utf8')).requiredV8Features;
const profile = selectV8Profile(values['v8-profile'], requirements);
const sdk = dir(values.sdk ?? process.env.ANDROID_HOME, 'Android SDK');
const ndk = dir(values.ndk ?? process.env.ANDROID_NDK_HOME, 'Android NDK');
const jdk = dir(values.jdk ?? process.env.JAVA_HOME, 'JDK');
const host = {win32:'windows-x86_64', linux:'linux-x86_64', darwin:'darwin-x86_64'}[process.platform];
if (!host) throw new Error('Unsupported build host');
const exe = name => name + (process.platform === 'win32' ? '.exe' : '');
const java = name => path.join(jdk, 'bin', exe(name));
function run(file, args, options) { execFileSync(file, args, {stdio:'inherit', ...options}); }
mkdirSync(path.dirname(output), {recursive:true});
const work = mkdtempSync(path.join(path.dirname(output), 'player-aar-'));
try {
  const archive = path.join(work, 'archive');
  const jni = path.join(archive, 'jni/arm64-v8a');
  const notices = path.join(archive, 'assets/egret-player-licenses');
  const classes = path.join(work, 'classes');
  for (const location of [jni,notices,classes]) mkdirSync(location, {recursive:true});
  const native = path.join(root, 'runtime-sdk/native');
  let rust = values['rust-lib'];
  if (!rust) {
    run('cargo', ['build','--locked','--offline','--release','--manifest-path',path.join(native,'Cargo.toml'),
      '--target','aarch64-linux-android','--target-dir',path.join(work,'rust')]);
    rust = path.join(work, 'rust/aarch64-linux-android/release/libegret_runtime_native.a');
  }
  run(path.join(ndk, 'toolchains/llvm/prebuilt', host, 'bin', exe('clang')), [
    '--target=aarch64-linux-android26','-DEGRET_ANDROID_PLAYER','-O2','-fPIC','-shared','-Wl,--no-undefined',
    // JNIEXPORT keeps the Java entry points visible. Private Rust archive members can be collected.
    '-fvisibility=hidden','-ffunction-sections','-fdata-sections','-Wl,--exclude-libs,ALL','-Wl,--icf=safe',
    '-Wl,-z,max-page-size=16384','-Wl,--gc-sections','-Wl,-s','-I',path.join(native,'include'),
    path.join(here,'../src/renderer_jni.c'), path.join(here,'../src/chunk_base64.c'), path.join(here,'../src/audio_jni.c'), path.resolve(rust), '-lGLESv3','-landroid','-llog','-laaudio',
    '-ldl','-lm','-o',path.join(jni,'libegret_player.so')]);
  const source = path.join(here,'src/org/egret/runtime/player');
  const sources = dir => readdirSync(dir).filter(file => file.endsWith('.java')).sort().map(file => path.join(dir,file));
  const javaFiles = sources(source);
  let buildId = profile, wasm = true;
  const classpath = [path.join(sdk,'platforms/android-36/android.jar')];
  copyFileSync(path.join(here,'proguard.txt'),path.join(archive,'proguard.txt'));
  if (profile !== 'webview') {
    const bundled = await bundleV8({profile, requirements, work, archive, jar:java('jar'), run,
      cache:path.resolve(values['v8-cache'] ?? path.join(path.dirname(output),'v8-cache')),
      strip:path.join(ndk,'toolchains/llvm/prebuilt',host,'bin',exe('llvm-strip'))});
    classpath.push(bundled.classes);
    buildId = bundled.id;
    wasm = bundled.wasm;
    javaFiles.push(...sources(path.join(here,'v8/org/egret/runtime/player')));
  }
  javaFiles.push(writeHostFactory(work,profile,buildId,wasm));
  const headers = path.join(work, 'headers');
  run(java('javac'), ['-encoding','UTF-8','--release','8','-classpath',classpath.join(path.delimiter),
    '-h',headers,'-d',classes,...javaFiles]);
  // Compare the linked surface with the actual Java declarations, including overloaded JNI names.
  const required = readdirSync(headers).filter(name => name.endsWith('.h')).flatMap(name =>
    Array.from(readFileSync(path.join(headers, name), 'utf8').matchAll(/JNICALL\s+(Java_\w+)\s*\(/g), match => match[1]));
  const symbols = execFileSync(path.join(ndk, 'toolchains/llvm/prebuilt', host, 'bin', exe('llvm-nm')),
    ['--dynamic','--defined-only','--format=posix',path.join(jni,'libegret_player.so')], {encoding:'utf8'});
  const exported = symbols.trim().split(/\r?\n/).map(line => line.split(/\s+/)[0]);
  if (!required.length || required.sort().join('\n') !== exported.sort().join('\n')) {
    throw new Error('Player exports differ from javac JNI headers: missing ' +
      required.filter(name => !exported.includes(name)) + ', unexpected ' + exported.filter(name => !required.includes(name)));
  }
  run(java('jar'), ['cf',path.join(archive,'classes.jar'),'-C',classes,'.']);
  const rustNotice = values['rust-notice'] ?? path.join(execFileSync('rustc',['--print','sysroot'],{encoding:'utf8'}).trim(),
    'share/doc/rust/COPYRIGHT-library.html');
  for (const [from,to] of [[rustNotice,'rust-library.html'],[path.join(ndk,'NOTICE'),'android-ndk.txt'],
    [path.join(ndk,'NOTICE.toolchain'),'android-toolchain.txt'],[path.join(root,'LICENSE'),'LICENSE'],
    [path.join(root,'NOTICE'),'NOTICE'],[path.join(root,'third-party/robust-predicates-3.0.3.LICENSE'),'robust-predicates.LICENSE']]) {
    copyFileSync(from,path.join(notices,to));
  }
  const manifest = readFileSync(path.join(here,'AndroidManifest.xml'),'utf8');
  writeFileSync(path.join(archive,'AndroidManifest.xml'), profile === 'webview' ? manifest :
    manifest.replace('android:minSdkVersion="26"', 'android:minSdkVersion="29"'));
  mkdirSync(path.join(archive, 'assets/egret-player-features'), {recursive: true});
  writeFileSync(path.join(archive, 'assets/egret-player-features/system-back-v1'), '1\n');
  writeFileSync(path.join(archive,'R.txt'),'');
  const result = path.join(work,'player.aar');
  run(java('jar'), ['cMf',result,'-C',archive,'.']);
  if (!existsSync(result)) throw new Error('AAR was not produced');
  copyFileSync(result, output);
} finally { rmSync(work, {recursive:true,force:true}); }
