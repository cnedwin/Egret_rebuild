// SPDX-License-Identifier: Apache-2.0
// Select the receiver's build inputs by complete repository-relative names.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { logicalPath } from '../../tools/lib/file-identity.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const common = new Set([
  '.node-version', 'LICENSE', 'NOTICE', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml',
  'tsconfig.json', 'tsconfig.base.json', 'tools/build.mjs', 'tools/generate-project-format.mjs',
  'tools/pack-single-file.mjs', 'tools/content/png.mjs', 'Wing/server/model-lod.mjs', 'tools/lib/file-identity.mjs',
  'third-party/jsonc-parser-3.3.1.LICENSE', 'third-party/pngjs-7.0.0.LICENSE',
  'third-party/robust-predicates-3.0.3.LICENSE', 'third-party/spine-core-4.3.13.LICENSE',
  'packages/contracts/schema/project-format.schema.json',
  'packages/engine/tsconfig.web.json', 'packages/engine/tsconfig.rendering.json',
  'knowledge-base/en/docs/rsdk-developer-preview.md', 'knowledge-base/Cns/docs/rsdk-developer-preview.md',
  'runtime-sdk/examples/shanhai/prepare.mjs', 'runtime-sdk/examples/shanhai/materials.mjs',
  'runtime-sdk/examples/shanhai/surface-colors.mjs',
  'runtime-sdk/examples/portable-skin/source.mjs', 'examples/play/roll3d.mjs',
  'runtime-sdk/native/Cargo.toml', 'runtime-sdk/native/Cargo.lock',
  'runtime-sdk/native/src/world_water_vertex.glsl', 'runtime-sdk/native/src/world_water_normal.glsl', 'runtime-sdk/native/src/world_water_fragment.glsl',
  'runtime-sdk/native/src/project_shader.glsl', 'runtime-sdk/native/src/project_shader_texture.glsl',
  'runtime-sdk/android/player/v8/project-bootstrap.js', 'runtime-sdk/preview/verify.mjs'
]);
for (const pkg of ['contracts', 'runtime', 'engine', 'project', 'spine']) {
  common.add('packages/' + pkg + '/package.json');
  common.add('packages/' + pkg + '/tsconfig.json');
}
for (const file of ['game.mjs', 'main.mjs', 'project.json', 'index.html', 'prepare.mjs',
  'lettering.mjs', 'preview.test.mjs']) common.add('runtime-sdk/examples/preview-game/' + file);
// The Roll3D adapter reads the original pinned level from the engine checkout.
for (const file of ['prepare.mjs','main.mjs','shared.mjs','hud.mjs'])
  common.add('runtime-sdk/examples/roll3d/' + file);
// Reuse the authenticated Rally model and original placement functions at caller build time.
common.add('runtime-sdk/examples/rally/source.json');
for (const file of ['prepare.mjs','game.mjs','main.mjs']) common.add('runtime-sdk/examples/instanced-rally/' + file);
// The mixed-material fixture also requires the exact caller-owned FPS model and placement source.
for (const file of ['source.json','prepare.mjs','game.mjs','main.mjs','composable.mjs','composable-main.mjs','composable-lighting.mjs','composable-lighting-main.mjs','composable-shadow.mjs','composable-shadow-main.mjs','composable-maps.mjs','composable-maps-main.mjs','performance.mjs','performance-main.mjs']) common.add('runtime-sdk/examples/mixed-fps/' + file);
// Original procedural particles: no developer-owned assets are required.
for (const file of ['game.mjs','main.mjs','project.json','index.html'])
  common.add('runtime-sdk/examples/additive-particles/' + file);
// The alpha mask panel generates original textures at runtime; no external assets.
for (const file of ['game.mjs','main.mjs','project.json','index.html'])
  common.add('runtime-sdk/examples/alpha-mask-ui/' + file);
// The same declarative market source is bundled for all native platforms and both browser backends.
for (const file of ['game.mjs','main.mjs','project.json','index.html','assets/icon.png'])
  common.add('runtime-sdk/examples/native-market-views/' + file);
// Deliver the compact browser reference adapter and its preparation instructions with
// every native kit; the pinned original game and its assets remain caller inputs.
for (const file of ['prepare-browser.mjs', 'browser-bundle.mjs', 'browser.mjs', 'browser-host.mjs', 'browser-assets.mjs'])
  common.add('runtime-sdk/examples/shared-game/' + file);
for (const language of ['en', 'Cns']) for (const file of ['rsdk-native-instancing.md', 'rsdk-native-mixed-materials.md', 'rsdk-native-full-runtime.md','rsdk-native-composable-lighting.md','rsdk-native-composable-ibl.md','rsdk-native-shadow-atlas-contract.md','rsdk-native-uv-billboard-contract.md','rsdk-native-fog-sky.md','rsdk-native-composable-particles.md','rsdk-native-composable-reflection.md','rsdk-native-composable-samplers.md','rsdk-native-advanced-transparency.md','rsdk-native-glsl-hooks.md','rsdk-native-metal-hooks.md','rsdk-native-composable-tiled-lights.md','rsdk-native-depth-post.md','rsdk-native-large-instances.md','rsdk-native-compressed-etc2.md','rsdk-native-segmented-geometry.md','rsdk-native-ui-host.md','rsdk-native-declarative-views.md','rsdk-native-performance-baseline.md','runtime-sdk-android-portable-audio.md','rsdk-native-alpha-mask.md','rsdk-native-affine-clip.md','rsdk-native-spine-tint.md','rsdk-shared-game-entry.md',
  'world3d-offline-lod.md', 'rsdk-native-adaptive-rendering.md',
  'android-project-player.md', 'native-portable-project.md', 'runtime-sdk-harmonyos.md', 'native-network-production.md','rsdk-native-static-layers.md','rsdk-native-coded-ui.md','rsdk-native-composable-water.md','rsdk-native-thin-transmission.md','rsdk-native-custom-shaders.md','native-texture-memory.md'])
  common.add('knowledge-base/' + language + '/docs/' + file);
// The campaign adapter reads the original game's checkout at build time.
for (const file of [
  'DecodeTexture.java', 'actors.mjs', 'bake-yard.mjs', 'browser.html', 'browser.mjs', 'chain.mjs',
  'check-duel.mjs', 'check-encounters.mjs', 'check-full-project.mjs', 'check-lit-temple.mjs',
  'check-temple-gate.mjs', 'decode-game-texture.mjs', 'duel.mjs', 'encounters.mjs', 'full-audio-source.json',
  'full-audio.mjs', 'full-controls.mjs', 'full-game-hud.mjs', 'full-game-save.mjs', 'full-game.mjs',
  'full-hud-atlas.mjs', 'full-hud.mjs', 'full-scene.mjs', 'full-source-lock.mjs', 'full-view-foley.mjs',
  'full-view-geometry.mjs', 'full-view.mjs', 'hero.mjs', 'lock-full-source.mjs', 'main.mjs', 'portable-duel.mjs',
  'portable-encounters.mjs', 'portable-hud.mjs', 'prepare-full-audio.mjs', 'prepare-portable-duel.mjs',
  'prepare-yard.mjs', 'prepare.mjs', 'read-equipment.mjs', 'solo.mjs', 'source.json', 'temple.mjs',
  'yard-lighting.mjs', 'yard-save.mjs', 'yard.mjs'
]) common.add('runtime-sdk/examples/snowtemple/' + file);
for (const file of ['commands', 'host', 'project-clips', 'project-effects', 'project-shaders', 'project-frame', 'project-affine-clip-probe', 'project-affine-clip-fixtures', 'project-spine-tint-probe','project-static-layers','project-static-layer-fixtures','project-layer-worldhud-fixtures','coded-color-frame','coded-color-fixtures', 'pumpedHost', 'scene'])
  common.add('runtime-sdk/scene/' + file + '.mjs');
for (const file of ['glb-container', 'input-files', 'host-services', 'editor-mailbox', 'player-storage', 'player-text-assets', 'portable-model',
  'portable-model-format', 'portable-model-lod', 'portable-viewport', 'portable-images','texture-memory','world-etc2-packet','world-etc2-resource','world-texture-residency', 'portable-scene', 'portable-shaders', 'portable-world3d', 'prepare-portable-glb', 'world3d-frame', 'world3d-instances', 'world3d-lighting', 'world3d-custom-fragment', 'world3d-reflection', 'world3d-post','world3d-glsl-hooks','world3d-metal-source','world3d-depth-post','world3d-scene-scale','world3d-ibl','world3d-advanced-shadows','world3d-uv-transform','world3d-billboard','world3d-fog-sky','world3d-fog-sky-probe','world3d-fog-sky-fixtures','world3d-water','world3d-water-probe','world3d-water-fixtures','world3d-thin-transmission','world3d-thin-transmission-probe','world3d-thin-transmission-fixtures','native-world3d-helpers','native-audio','native-world-pages','native-atlas-labels','native-ui-host','native-game-views','native-view-confirm','native-paragraph-provider',
  'wing-session', 'wing-world', 'wing-vector', 'wing-assets', 'wing-profile', 'wing-palette', 'wing-textures', 'wing-glyphs', 'wing-particles',
  'wing-bake', 'wing-blend', 'wing-erase', 'wing-frame', 'wing-glow', 'wing-ground', 'wing-hover', 'wing-names', 'wing-packet', 'wing-page', 'wing-photo', 'wing-residency', 'wing-shaders', 'wing-skin', 'wing-text-input',
  'web-renderers', 'no-web-renderer',
  'game-capabilities', 'shared-game', 'shared-game-capabilities', 'native-play3d-session',
  'portable-engine-project', 'native-asset-reader', 'player-project', 'player-raster', 'portable-run-raster', 'player-text-pages', 'network', 'network-profile', 'network-mailbox'])
  common.add('runtime-sdk/project/' + file + '.mjs');
for (const file of ['android-player-project', 'android-player-portable', 'android-player-network', 'shared-game', 'native-play3d-session', 'native-assets','native-audio','native-exact-host'])
  common.add('runtime-sdk/project/' + file + '.d.ts');

// All three exporters accept the shared portable entry. Original game assets,
// external preparation tools and licensed font files still belong to the developer.
const lanternPortable = ['prepare.mjs', 'prepare-portable.mjs', 'portable.mjs', 'portable-raster.mjs', 'portable-lettering.java',
    'assets-jpeg.java', 'assets-lettering.mjs', 'assets-prepare.mjs', 'assets.mjs',
    'main.mjs', 'campaign.mjs', 'model.mjs', 'overlay.mjs', 'check-portable.mjs',
    'portable-audio.mjs', 'prepare-audio.mjs', 'check-portable-audio.mjs'].map(file => 'runtime-sdk/examples/lantern-shadows/' + file);

const ios = new Set(['CMakeLists.txt', 'build.sh', 'package-device.sh', 'package-game.py', 'ios_distribution.py', 'ios_plugins.py', 'ios_asset_packs.py', 'verify-simulator.py', 'ios_privacy.py', 'ios_symbols.py', 'metal-libraries.mjs', 'packed-audio.mjs', 'prepare-media.mjs', 'prepare-model.mjs', 'prepare.mjs', 'entry.mjs',
  'scene.mjs', 'glyphs.mjs', 'raster.mjs', 'images.mjs', 'packaged-assets.mjs', 'asset-example.mjs', 'fixture-game.mjs',
  'observe-project.mjs', 'prepare-astc.mjs', 'encode-astc.m'].map(file => 'runtime-sdk/ios/' + file));
for (const language of ['en','Cns']) ios.add('knowledge-base/'+language+'/docs/rsdk-ios-astc.md');
for (const file of lanternPortable) ios.add(file);
const harmonyos = new Set([
  ...lanternPortable, 'runtime-sdk/examples/lantern-shadows/qa-audio-probe.mjs',
  'runtime-sdk/ios/packaged-assets.mjs', 'runtime-sdk/ios/images.mjs',
  'runtime-sdk/examples/snowtemple/prepare-harmony-audio.mjs',
  'knowledge-base/en/docs/harmonyos-snowtemple-audio.md', 'knowledge-base/Cns/docs/harmonyos-snowtemple-audio.md',
  'knowledge-base/en/docs/harmonyos-snowtemple-device.md', 'knowledge-base/Cns/docs/harmonyos-snowtemple-device.md',
  'knowledge-base/en/docs/harmonyos-snowtemple-diagnostic.md', 'knowledge-base/Cns/docs/harmonyos-snowtemple-diagnostic.md',
  'knowledge-base/en/docs/runtime-sdk-harmony-lantern-audio.md', 'knowledge-base/Cns/docs/runtime-sdk-harmony-lantern-audio.md',
  'knowledge-base/en/docs/runtime-sdk-harmonyos.md', 'knowledge-base/Cns/docs/runtime-sdk-harmonyos.md',
  'knowledge-base/en/docs/runtime-sdk-harmony-audio.md', 'knowledge-base/Cns/docs/runtime-sdk-harmony-audio.md',
  ...['portable-engine-project', 'player-project', 'player-raster', 'player-text-pages', 'portable-android-text', 'network', 'network-profile']
    .map(file => 'runtime-sdk/project/' + file + '.mjs'),
  ...['README.md', 'README.zh-CN.md', 'prepare.mjs', 'build.mjs', 'entry.mjs', 'session.mjs',
    'clock.mjs', 'asset-layout.mjs', 'asset-reads.mjs', 'packaged-assets.mjs',
    'check-prepared.mjs', 'check-save-entry.mjs', 'check-network-entry.mjs', 'check-editor-panel.mjs',
    'raster.mjs', 'network-mailbox.mjs', 'editor-mailbox.mjs', 'network/NetworkProvider.ets',
    'senses.mjs', 'senses/PhoneVibration.ets', 'senses/PhoneMotion.ets', 'senses/PhoneLocation.ets',
    'examples/editor-panel.mjs', 'examples/advanced-2d.mjs', 'examples/advanced-world3d.mjs', 'examples/network-probe.mjs', 'examples/raster-panel.mjs',
    'examples/prepare-raster-panel.mjs', 'examples/audio-probe.mjs', 'examples/prepare-audio-probe.mjs',
    'examples/touch-square.mjs', 'examples/save-lantern.mjs',
    'project/.gitignore', 'project/build-profile.json5', 'project/oh-package.json5',
    'project/hvigorfile.ts', 'project/openharmony-sdk.mjs', 'project/commercial-sdk.mjs',
    'project/hvigor/hvigor-config.json5', 'project/entry/build-profile.json5',
    'project/entry/hvigorfile.ts', 'project/entry/oh-package.json5',
    'project/AppScope/app.json5', 'project/entry/src/main/module.json5',
    'project/entry/src/main/cpp/CMakeLists.txt'].map(file => 'runtime-sdk/harmonyos/' + file)
]);
const android = new Set(['icu-19dfb44.LICENSE', 'v8-15.8.62.52.NOTICES'].map(file => 'third-party/' + file));
for (const file of lanternPortable) android.add(file);
for (const language of ['en','Cns']) android.add('knowledge-base/' + language + '/docs/runtime-sdk-native-custom-fragment.md');
for (const file of ['v8-dependencies.mjs', 'v8-provenance.json', 'src/chunk_base64.c', 'src/renderer_jni.c', 'src/audio_jni.c',
  'network/install.mjs', 'network/licenses/Java-WebSocket-1.6.0.LICENSE', 'network/licenses/slf4j-2.0.13.LICENSE',
  'network/src/org/egret/runtime/network/PlayerNetwork.java']) android.add('runtime-sdk/android/' + file);
for (const file of ['AndroidManifest.xml', 'app-resources.mjs', 'build-aar.mjs', 'bundle-v8.mjs', 'channel-libraries.mjs',
  'check-page-alignment.mjs', 'compare-release-apks.mjs', 'create-app.mjs', 'export-project.mjs', 'proguard.txt', 'stage-revision.mjs',
  'sync-debug.mjs', 'v8-profile.mjs', 'pack-build-kit.mjs', 'build-kit-dependencies.mjs',
  'verify-build-kit.mjs', 'handoff.mjs', 'prepare-original5.mjs', 'original5-abi.mjs']) android.add('runtime-sdk/android/player/' + file);
// The Android source kit can itself assemble a detached offline receiver kit.
// Build-only Unicode adapters belong to the Android exporter, not game.js.
android.add('runtime-sdk/project/trimmed-unicode-regex.mjs');
android.add('tools/egret-migrate/package.json');
for (const language of ['en','Cns']) {
  android.add('knowledge-base/'+language+'/docs/android-migration-build-kit.md');
  android.add('knowledge-base/'+language+'/docs/rsdk-trimmed-unicode.md');
  android.add('knowledge-base/'+language+'/docs/rsdk-native-offscreen-canvas.md');
}
for (const file of ['legacy-web.mjs', 'legacy-eui.mjs', 'legacy-bones.mjs'])
  android.add('tools/egret-migrate/' + file);

// Source groups mirror the TS projects and native compilers. Artifact, vendor, test and private trees
// cannot enter via directory recursion. Only first-party Spine adapter sources travel in the kits.
const commonGroups = [
  /^packages\/(?:contracts|runtime|engine|project|spine)\/src\/(?:[\w-]+\/)*[\w.-]+\.ts$/,
  /^packages\/engine\/(?:rendering|web)\/(?:[\w-]+\/)*[\w.-]+\.ts$/,
  /^runtime-sdk\/native\/(?:src\/[\w-]+\.(?:rs|vert|frag)|include\/[\w-]+\.h)$/
];
const iosApp = /^runtime-sdk\/ios\/app\/[\w-]+\.(?:m|h|plist|metal|swift)$/;
const harmonyGroups = [
  /^runtime-sdk\/harmonyos\/project\/(?:AppScope|entry\/src\/main)\/resources\/(?:[\w-]+\/)*[\w.-]+\.(?:json|svg)$/,
  /^runtime-sdk\/harmonyos\/project\/entry\/src\/main\/cpp\/[\w-]+\.(?:cpp|h)$/,
  /^runtime-sdk\/harmonyos\/project\/entry\/src\/main\/cpp\/types\/libegret_runtime\/(?:index\.d\.ts|oh-package\.json5)$/,
  /^runtime-sdk\/harmonyos\/project\/entry\/src\/main\/ets\/(?:[\w-]+\/)*[\w-]+\.ets$/
];
const androidGroups = [
  /^runtime-sdk\/android\/player\/(?:v8|src)\/org\/egret\/runtime\/player\/\w+\.java$/,
  /^runtime-sdk\/android\/player\/consumers\/[\w-]+\.(?:java|gradle)$/,
  /^runtime-sdk\/project\/[\w-]+\.(?:mjs|d\.ts)$/,
  /^tools\/egret-migrate\/compat\/[\w-]+\.(?:mjs|d\.mts)$/
];
const commit = process.argv[2];
if (!/^[a-f0-9]{40}$/.test(commit)) throw Error('Expected a full source commit');
const tree = execFileSync('git', ['ls-tree', '--full-tree', '-rz', commit], {
  cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024
});
const inventory = { android: [], ios: [], harmonyos: [] };
for (const record of tree.split('\0')) {
  if (!record) continue;
  const tab = record.indexOf('\t');
  const name = record.slice(tab + 1);
  if (/(^|\/)(?:node_modules|dist|target|work|private|vendor|build|tests?)(\/|$)/i.test(name)) continue;
  const shared = common.has(name) || commonGroups.some(pattern => pattern.test(name));
  const inAndroid = shared || android.has(name) || (name !== 'runtime-sdk/project/check-portable-bundles.mjs'
    && androidGroups.some(pattern => pattern.test(name)));
  const inIos = shared || ios.has(name) || iosApp.test(name);
  const inHarmony = shared || harmonyos.has(name) || harmonyGroups.some(pattern => pattern.test(name));
  if (!inAndroid && !inIos && !inHarmony) continue;
  const [mode, type, oid] = record.slice(0, tab).split(' ');
  if (type !== 'blob' || !['100644', '100755'].includes(mode)) throw Error('Expected regular source: ' + name);
  const entry = { path: logicalPath(name), mode, oid };
  if (inAndroid) inventory.android.push(entry);
  if (inIos) inventory.ios.push(entry);
  if (inHarmony) inventory.harmonyos.push(entry);
}
for (const [target, required] of [['android', android], ['ios', ios], ['harmonyos', harmonyos]]) {
  const names = new Set(inventory[target].map(file => file.path));
  for (const name of [...common, ...required]) if (!names.has(name)) throw Error('Missing kit source: ' + name);
}
process.stdout.write(JSON.stringify(inventory));
