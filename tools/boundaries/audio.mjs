// SPDX-License-Identifier: Apache-2.0
import path from 'node:path';
import { files, mouseExports, mouseSame, root, uiGraphEdges, uiRead } from './common.mjs';
import { textEntries } from './text.mjs';
// Sound: a DOM-free mixer entry and a Web Audio entry, each with one implementation module. The
// mixer is built on the runtime alone, the browser module on the mixer entry alone, neither starts
// a timer or a request, and no other entry has either.
const audioTypes = [
  'AudioBackend',
  'AudioBackendBus',
  'AudioBackendSound',
  'AudioBackendStart',
  'AudioBackendVoice',
  'AudioBus',
  'AudioBusOptions',
  'AudioBusSnapshot',
  'AudioEndReason',
  'AudioFade',
  'AudioMixer',
  'AudioMixerOptions',
  'AudioMixerSnapshot',
  'AudioMixerState',
  'AudioMusicOptions',
  'AudioPlayOptions',
  'AudioSound',
  'AudioVoice',
  'AudioVoiceState'
];
const audioBrowserTypes = [
    'BrowserAudio',
    'BrowserAudioOptions',
    'BrowserAudioInput',
    'BrowserAudioInputOptions',
    'BrowserAudioGlide',
    'WebAudioBackend',
    'WebAudioBackendOptions'
  ],
  audioBrowserValues = ['createBrowserAudio', 'createWebAudioBackend'];
for (const [file, value, types] of [
  ['packages/engine/src/audio.ts', 'createAudioMixer', audioTypes],
  ['packages/engine/dist/audio.js', 'createAudioMixer', []],
  ['packages/engine/dist/audio.d.ts', 'createAudioMixer', audioTypes],
  ['packages/engine/web/audio.ts', audioBrowserValues, audioBrowserTypes],
  ['packages/engine/dist/web/audio.js', audioBrowserValues, []],
  ['packages/engine/dist/web/audio.d.ts', audioBrowserValues, audioBrowserTypes]
]) {
  const surface = mouseExports(uiRead(file), file);
  if (!mouseSame(surface.values, Array.isArray(value) ? value : [value]) || !mouseSame(surface.types, types))
    throw new Error('Audio: exact entry exports mismatch: ' + file);
}
if (
  !mouseSame(Object.keys(await import('@egret/engine/audio')), ['createAudioMixer']) ||
  !mouseSame(Object.keys(await import('@egret/engine/web/audio')), audioBrowserValues)
)
  throw new Error('Audio: optional runtime values mismatch');
for (const [label, values, stem] of textEntries) {
  const body = uiRead(stem + '.d.ts');
  for (const name of [...audioTypes, ...audioBrowserTypes, 'createAudioMixer', ...audioBrowserValues])
    if (name in values || new RegExp('\\b' + name + '\\b').test(body))
      throw new Error('Audio: leaked to default/other entry: ' + label + '/' + name);
}
const audioImports = {
  'src/audio.ts': ['./audio/audioMixer.js', './audio/audioTypes.js'],
  'dist/audio.js': ['./audio/audioMixer.js'],
  'dist/audio.d.ts': ['./audio/audioMixer.js', './audio/audioTypes.js'],
  'src/audio/audioMixer.ts': ['@egret/runtime', './audioTypes.js'],
  'dist/audio/audioMixer.js': ['@egret/runtime'],
  'dist/audio/audioMixer.d.ts': ['./audioTypes.js'],
  'src/audio/audioTypes.ts': [],
  'dist/audio/audioTypes.js': [],
  'dist/audio/audioTypes.d.ts': [],
  'web/audio.ts': ['./platform/BrowserAudio.js', './platform/BrowserAudio.js'],
  'dist/web/audio.js': ['./platform/BrowserAudio.js'],
  'dist/web/audio.d.ts': ['./platform/BrowserAudio.js', './platform/BrowserAudio.js'],
  'web/platform/BrowserAudio.ts': ['@egret/runtime', '@egret/engine/audio', '@egret/engine/audio'],
  'dist/web/platform/BrowserAudio.js': ['@egret/runtime', '@egret/engine/audio'],
  'dist/web/platform/BrowserAudio.d.ts': ['@egret/engine/audio']
};
for (const [file, expected] of Object.entries(audioImports)) {
  const body = uiRead('packages/engine/' + file),
    observed = uiGraphEdges(body).map(([, target]) => target);
  if (!mouseSame(observed, expected) || /\bimport\s*\(/.test(body))
    throw new Error('Audio: exact graph mismatch: ' + file);
  if (/\b(?:setTimeout|setInterval|requestAnimationFrame|fetch|Worker|XMLHttpRequest|localStorage)\b/.test(body))
    throw new Error('Audio: acquired automatic host work: ' + file);
}
const audioAllowed = {
  'src/audio/audioMixer.js': ['src/audio.ts'],
  'dist/audio/audioMixer.js': ['dist/audio.js', 'dist/audio.d.ts'],
  'web/platform/BrowserAudio.js': ['web/audio.ts'],
  'dist/web/platform/BrowserAudio.js': ['dist/web/audio.js', 'dist/web/audio.d.ts']
};
for (const file of [
  ...files(path.join(root, 'packages/engine/src')),
  ...files(path.join(root, 'packages/engine/web')),
  ...files(path.join(root, 'packages/engine/rendering')),
  ...files(path.join(root, 'packages/engine/dist'))
]) {
  if (!/\.(?:ts|js)$/.test(file)) continue;
  const relative = path.relative(path.join(root, 'packages/engine'), file).split(path.sep).join('/');
  for (const [, target] of uiGraphEdges(uiRead('packages/engine/' + relative)))
    if (target.startsWith('.')) {
      const resolved = path
        .relative(path.join(root, 'packages/engine'), path.resolve(path.dirname(file), target))
        .split(path.sep)
        .join('/');
      if (Object.hasOwn(audioAllowed, resolved) && !audioAllowed[resolved].includes(relative))
        throw new Error('Audio: implementation module imported outside its entry: ' + relative);
    }
}
