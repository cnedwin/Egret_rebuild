// SPDX-License-Identifier: Apache-2.0
import path from 'node:path';
import { files, mouseExports, mouseSame, root, uiGraphEdges, uiRead } from './common.mjs';
import { textEntries } from './text.mjs';
// Particles: one DOM-free entry built on the runtime alone. It starts no timer or request, and no other entry has it.
const particlesTypes = [
  'ParticleBurstSite',
  'ParticleEmitter',
  'ParticleEmitterOptions',
  'ParticleRange',
  'ParticleShape',
  'ParticleSnapshot',
  'ParticleView',
  'Trail2D',
  'Trail2DOptions',
  'Trail2DPoint',
  'Trail2DSnapshot'
];
const particlesValues = ['createParticleEmitter', 'createTrail2D'];
for (const [file, values, types] of [
  ['packages/engine/src/particles.ts', particlesValues, particlesTypes],
  ['packages/engine/dist/particles.js', particlesValues, []],
  ['packages/engine/dist/particles.d.ts', particlesValues, particlesTypes]
]) {
  const surface = mouseExports(uiRead(file), file);
  if (!mouseSame(surface.values, values) || !mouseSame(surface.types, types))
    throw new Error('Particles: exact entry exports mismatch: ' + file);
}
if (!mouseSame(Object.keys(await import('@egret/engine/particles')), particlesValues))
  throw new Error('Particles: optional runtime values mismatch');
for (const [label, values, stem] of textEntries) {
  const body = uiRead(stem + '.d.ts');
  for (const name of [...particlesTypes, ...particlesValues])
    if (name in values || new RegExp('\\b' + name + '\\b').test(body))
      throw new Error('Particles: leaked to default/other entry: ' + label + '/' + name);
}
const particlesImports = {
  'src/particles.ts': [
    './particles/particleEmitter.js',
    './particles/particleTypes.js',
    './particles/trail2D.js',
    './particles/trail2DTypes.js'
  ],
  'dist/particles.js': ['./particles/particleEmitter.js', './particles/trail2D.js'],
  'dist/particles.d.ts': [
    './particles/particleEmitter.js',
    './particles/particleTypes.js',
    './particles/trail2D.js',
    './particles/trail2DTypes.js'
  ],
  'src/particles/particleEmitter.ts': ['@egret/contracts', '@egret/runtime', '@egret/contracts', './particleTypes.js'],
  'dist/particles/particleEmitter.js': ['@egret/contracts', '@egret/runtime', '@egret/contracts'],
  'dist/particles/particleEmitter.d.ts': ['./particleTypes.js'],
  'src/particles/particleTypes.ts': ['@egret/runtime'],
  'dist/particles/particleTypes.js': [],
  'dist/particles/particleTypes.d.ts': ['@egret/runtime'],
  'src/particles/trail2D.ts': ['@egret/contracts', '@egret/runtime', '@egret/runtime', './trail2DTypes.js'],
  'dist/particles/trail2D.js': ['@egret/contracts', '@egret/runtime'],
  'dist/particles/trail2D.d.ts': ['./trail2DTypes.js'],
  'src/particles/trail2DTypes.ts': ['@egret/runtime'],
  'dist/particles/trail2DTypes.js': [],
  'dist/particles/trail2DTypes.d.ts': ['@egret/runtime']
};
for (const [file, expected] of Object.entries(particlesImports)) {
  const body = uiRead('packages/engine/' + file),
    observed = uiGraphEdges(body).map(([, target]) => target);
  if (!mouseSame(observed, expected) || /\bimport\s*\(/.test(body))
    throw new Error('Particles: exact graph mismatch: ' + file);
  if (/\b(?:setTimeout|setInterval|requestAnimationFrame|fetch|Worker|XMLHttpRequest|localStorage)\b/.test(body))
    throw new Error('Particles: acquired automatic host work: ' + file);
}
const particlesAllowed = {
  'src/particles/particleEmitter.js': ['src/particles.ts'],
  'dist/particles/particleEmitter.js': ['dist/particles.js', 'dist/particles.d.ts'],
  'src/particles/trail2D.js': ['src/particles.ts'],
  'dist/particles/trail2D.js': ['dist/particles.js', 'dist/particles.d.ts']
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
      if (Object.hasOwn(particlesAllowed, resolved) && !particlesAllowed[resolved].includes(relative))
        throw new Error('Particles: implementation module imported outside its entry: ' + relative);
    }
}
