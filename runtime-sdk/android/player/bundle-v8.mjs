// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareV8 } from '../v8-dependencies.mjs';
import provenance from '../v8-provenance.json' with {type: 'json'};

// A builder may stage reviewed native builds in the regular dependency cache.
// The package identity always comes from the kit. The cache supplies bytes only.
export function selectPlayerBuild(profile, requirements, cache, builds = provenance.playerBuilds) {
  if (profile !== 'trimmed' || !builds) return;
  function read(pin, kind) {
    if (!pin) return;
    const file = path.join(cache, 'egret-' + pin.sha256);
    const info = lstatSync(file, {throwIfNoEntry:false});
    if (!info) return;
    if (!info.isFile() || info.size !== pin.bytes) throw new Error('Invalid ' + kind + ' file or size');
    const bytes = readFileSync(file);
    if (createHash('sha256').update(bytes).digest('hex') !== pin.sha256) throw new Error('Unexpected ' + kind + ' digest');
    return bytes;
  }
  // Absence of a declaration is not evidence that deferred scripts and SDKs need no Wasm.
  const candidates = Array.isArray(requirements) && !requirements.length ? ['js', 'wasm'] : ['wasm'];
  for (const name of candidates) {
    const binary = read(builds[name], 'V8');
    if (!binary) continue;
    const notices = read(builds.notices, 'V8 notices');
    if (!notices) throw new Error('Missing V8 notices for the cached build');
    return {binary, notices, sha256:builds[name].sha256, wasm:name === 'wasm'};
  }
}

const here = path.dirname(fileURLToPath(import.meta.url));

// Keep extraction outside the published AAR. Only the pinned runtime, arm64 ELF,
// applicable notices, and the selected profile's data cross this boundary.
export async function bundleV8({profile, requirements, cache, work, archive, jar, strip, run}) {
  const working = (...parts) => path.join(work, 'upstream-v8', ...parts);
  for (const dir of ['assets/licenses', 'lib/arm64-v8a']) mkdirSync(working(dir), {recursive:true});
  const build = selectPlayerBuild(profile, requirements, cache);
  const v8 = await prepareV8({profile, cache, working, jar, strip, run, playerBinary:build?.binary});
  for (const name of v8.entries) {
    let destination;
    if (name.startsWith('lib/')) destination = 'jni/' + name.slice(4);
    else if (name.startsWith('assets/licenses/')) destination = 'assets/egret-player-licenses/' + path.basename(name);
    else if (name === 'assets/v8-profile.txt') destination = 'assets/egret-player-host.txt';
    else if (name === 'assets/icudtl.dat' || name === 'assets/icu-sha256.txt') destination = 'assets/egret-player-v8/' + path.basename(name);
    else throw new Error('Unknown pinned runtime entry: ' + name);
    const target = path.join(archive, destination);
    mkdirSync(path.dirname(target), {recursive:true});
    copyFileSync(working(name), target);
  }
  const assets = path.join(archive, 'assets/egret-player-v8');
  mkdirSync(assets, {recursive:true});
  if (build) {
    writeFileSync(path.join(archive, 'assets/egret-player-licenses/egret-v8.NOTICES'), build.notices);
    writeFileSync(path.join(assets, 'native-build.json'), JSON.stringify({sha256:build.sha256, wasm:build.wasm}) + '\n');
  }
  copyFileSync(path.join(here,'v8/project-bootstrap.js'), path.join(assets,'bootstrap.js'));
  mkdirSync(path.join(archive,'libs'), {recursive:true});
  copyFileSync(v8.classes, path.join(archive,'libs/javet.jar'));
  // Javet resolves Java classes and callback signatures from native code.
  // Its published consumer file is empty. Preserve that ABI in an R8-enabled game.
  appendFileSync(path.join(archive, 'proguard.txt'), [
    '', readFileSync(v8.consumerRules, 'utf8'),
    '-keepattributes RuntimeVisibleAnnotations,AnnotationDefault',
    '-keep class com.caoccao.javet.** { *; }',
    '-keepclassmembers class org.egret.runtime.player.** { @com.caoccao.javet.annotations.V8Function <methods>; }', ''
  ].join('\n'));
  return {classes:v8.classes, wasm:build?.wasm ?? true, id:build?.sha256 ?? provenance.profiles[profile].sha256};
}

// javac sees one factory. The base AAR has no class linkage to the optional VM.
export function writeHostFactory(work, profile, buildId, wasm) {
  const expression = profile === 'webview' ? 'new PlayerScripts(owner, activity, project)' :
    'new JavetProjectScripts(owner, activity, project, PROFILE)';
  const file = path.join(work, 'BundledScripts.java');
  writeFileSync(file, [
    'package org.egret.runtime.player;', 'final class BundledScripts {',
    '    static final boolean JS_ONLY = ' + !wasm + ';',
    '    static final String VM_BUILD = "' + buildId + '";',
    '    static final String PROFILE = "' + profile + '";',
    '    static ScriptSession open(EgretPlayerView owner, android.app.Activity activity, ProjectAssets project) throws Exception {',
    '        return ' + expression + ';', '    }', '}', ''
  ].join('\n'));
  return file;
}
