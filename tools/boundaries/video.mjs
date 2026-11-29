// SPDX-License-Identifier: Apache-2.0
import path from 'node:path';
import { files, mouseExports, mouseSame, root, uiGraphEdges, uiRead } from './common.mjs';
import { textEntries } from './text.mjs';
// Video: one DOM-free entry built on the runtime alone. It starts no timer or request, and no other entry has it.
const videoTypes = [
  'Video',
  'VideoFrame',
  'VideoOptions',
  'VideoSnapshot',
  'VideoSource',
  'VideoSourceState',
  'VideoState'
];
const videoValues = ['createVideo'];
for (const [file, values, types] of [
  ['packages/engine/src/video.ts', videoValues, videoTypes],
  ['packages/engine/dist/video.js', videoValues, []],
  ['packages/engine/dist/video.d.ts', videoValues, videoTypes]
]) {
  const surface = mouseExports(uiRead(file), file);
  if (!mouseSame(surface.values, values) || !mouseSame(surface.types, types))
    throw new Error('Video: exact entry exports mismatch: ' + file);
}
if (!mouseSame(Object.keys(await import('@egret/engine/video')), videoValues))
  throw new Error('Video: optional runtime values mismatch');
for (const [file, types] of [
  ['packages/engine/web/video.ts', ['BrowserVideo', 'BrowserVideoOptions', 'BrowserVideoSource']],
  ['packages/engine/dist/web/video.js', []],
  ['packages/engine/dist/web/video.d.ts', ['BrowserVideo', 'BrowserVideoOptions', 'BrowserVideoSource']]
]) {
  const surface = mouseExports(uiRead(file), file);
  if (!mouseSame(surface.values, ['createBrowserVideo']) || !mouseSame(surface.types, types))
    throw new Error('Video: exact browser entry exports mismatch: ' + file);
}
if (!mouseSame(Object.keys(await import('@egret/engine/web/video')), ['createBrowserVideo']))
  throw new Error('Video: optional browser values mismatch');
for (const [label, values, stem] of textEntries) {
  const body = uiRead(stem + '.d.ts');
  for (const name of [...videoTypes, ...videoValues])
    if (name in values || new RegExp('\\b' + name + '\\b').test(body))
      throw new Error('Video: leaked to default/other entry: ' + label + '/' + name);
}
const videoImports = {
  'src/video.ts': ['./video/videoPlayer.js', './video/videoTypes.js'],
  'dist/video.js': ['./video/videoPlayer.js'],
  'dist/video.d.ts': ['./video/videoPlayer.js', './video/videoTypes.js'],
  'src/video/videoPlayer.ts': ['@egret/runtime', '@egret/runtime', './videoTypes.js'],
  'dist/video/videoPlayer.js': ['@egret/runtime'],
  'dist/video/videoPlayer.d.ts': ['./videoTypes.js'],
  'src/video/videoTypes.ts': ['@egret/runtime', '@egret/contracts'],
  'dist/video/videoTypes.js': [],
  'dist/video/videoTypes.d.ts': ['@egret/runtime', '@egret/contracts'],
  'web/video.ts': ['./platform/BrowserVideo.js', './platform/BrowserVideo.js'],
  'dist/web/video.js': ['./platform/BrowserVideo.js'],
  'dist/web/video.d.ts': ['./platform/BrowserVideo.js', './platform/BrowserVideo.js'],
  'web/platform/BrowserVideo.ts': [
    '@egret/runtime',
    '@egret/contracts',
    '@egret/engine/video',
    '@egret/engine/video',
    '@egret/runtime'
  ],
  'dist/web/platform/BrowserVideo.js': ['@egret/runtime', '@egret/contracts', '@egret/engine/video'],
  'dist/web/platform/BrowserVideo.d.ts': ['@egret/engine/video', '@egret/runtime']
};
for (const [file, expected] of Object.entries(videoImports)) {
  const body = uiRead('packages/engine/' + file),
    observed = uiGraphEdges(body).map(([, target]) => target);
  if (!mouseSame(observed, expected) || /\bimport\s*\(/.test(body))
    throw new Error('Video: exact graph mismatch: ' + file);
  if (/\b(?:setTimeout|setInterval|requestAnimationFrame|fetch|Worker|XMLHttpRequest|localStorage)\b/.test(body))
    throw new Error('Video: acquired automatic host work: ' + file);
}
const videoAllowed = {
  'src/video/videoPlayer.js': ['src/video.ts'],
  'dist/video/videoPlayer.js': ['dist/video.js', 'dist/video.d.ts'],
  'web/platform/BrowserVideo.js': ['web/video.ts'],
  'dist/web/platform/BrowserVideo.js': ['dist/web/video.js', 'dist/web/video.d.ts']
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
      if (Object.hasOwn(videoAllowed, resolved) && !videoAllowed[resolved].includes(relative))
        throw new Error('Video: implementation module imported outside its entry: ' + relative);
    }
}
