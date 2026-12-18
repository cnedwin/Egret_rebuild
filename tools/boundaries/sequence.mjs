// SPDX-License-Identifier: Apache-2.0
import path from 'node:path';
import { files, root, uiGraphEdges, uiRead, uiSame } from './common.mjs';
import { textEntries } from './text.mjs';
import { m22SequenceLiteralClosure, sequenceResetLiteralClosure } from './closures.mjs';
// Optional sequence controls preserve the default entries and eager private bridge.
const sequenceValues = ['createSequenceController', 'createSequenceCullView', 'createSequenceResetSlot'];
const sequenceResetTypes = [
  'SequenceResetInitial',
  'SequenceResetActive',
  'SequenceResetRequest',
  'SequenceResetState',
  'SequenceResetTicket',
  'SequenceResetSlot'
];
const sequenceTypes = [
  'SequenceMarker',
  'SequenceControllerOptions',
  'SequenceControllerState',
  'SequenceEventSource',
  'SequenceControllerEvent',
  'SequenceSeekRequest',
  'SequenceControllerStatus',
  'SequenceController',
  'SequenceCullView'
];
const sequenceFacade = await import('@egret/engine/animation');
if (!uiSame(Object.keys(sequenceFacade), sequenceValues))
  throw new Error('M2.2: exact optional sequence values mismatch');
for (const [file, typed] of [
  ['packages/engine/src/animation/index.ts', true],
  ['packages/engine/dist/animation/index.js', false],
  ['packages/engine/dist/animation/index.d.ts', true]
]) {
  const expected =
    "export{createSequenceController}from'./sequenceController.js';" +
    (typed ? 'exporttype{' + sequenceTypes.join(',') + "}from'./types.js';" : '') +
    "export{createSequenceCullView}from'./sequenceCull.js';" +
    "export{createSequenceResetSlot}from'./sequenceResetSlot.js';" +
    (typed ? 'exporttype{' + sequenceResetTypes.join(',') + "}from'./sequenceResetTypes.js';" : '');
  if (uiRead(file).replace(/\s+/g, '').replaceAll('"', "'") !== expected)
    throw new Error('M2.2: exact optional sequence facade mismatch: ' + file);
}
if (Object.keys(await import('./../../packages/engine/dist/animation/sequenceResetTypes.js')).length !== 0)
  throw new Error('M2.4: RESET types acquired runtime values');
if (Object.keys(await import('./../../packages/engine/dist/animation/types.js')).length !== 0)
  throw new Error('M2.2: sequence types acquired runtime values');
const sequencePrivate = [
  'requireResetController',
  'sequenceCommandsWaiting',
  'authenticateContentLoader',
  'registerContentLoader',
  'SequenceTargetClaims',
  'createSequenceTargetClaims',
  'SequenceScopePort',
  'SequenceControllerEnginePort',
  'SequenceControllerEngineOwner',
  'registerSequenceControllerEngine',
  'requireSequenceControllerEngine',
  'SequenceCoordinator',
  'getSequenceCoordinator'
];
for (const [label, values, stem] of [
  ...textEntries,
  ['engine/ui', await import('@egret/engine/ui'), 'packages/engine/dist/ui/index']
]) {
  const declaration = uiRead(stem + '.d.ts');
  for (const name of [...sequenceValues, ...sequenceTypes, ...sequenceResetTypes, ...sequencePrivate])
    if (name in values || new RegExp('\\b' + name + '\\b').test(declaration))
      throw new Error('M2.2: sequence authority leaked outside optional entry: ' + label + '/' + name);
}
for (const name of sequencePrivate)
  if (
    name in sequenceFacade ||
    new RegExp('\\b' + name + '\\b').test(uiRead('packages/engine/dist/animation/index.d.ts'))
  )
    throw new Error('M2.2: private sequence authority leaked: ' + name);
const sequenceFactoryImporters = new Set([
  'src/core/Engine.ts',
  'dist/core/Engine.js',
  'src/animation/sequenceController.ts',
  'dist/animation/sequenceController.js',
  'src/animation/sequenceCoordinator.ts',
  'dist/animation/sequenceCoordinator.js',
  'dist/animation/sequenceCoordinator.d.ts',
  'dist/animation/sequenceController.d.ts',
  'src/animation/sequenceResetSlot.ts',
  'dist/animation/sequenceResetSlot.js'
]);
const sequenceClaimImporters = new Set([
  'src/core/Engine.ts',
  'dist/core/Engine.js',
  'src/sequence/sequencePlayback.ts',
  'dist/sequence/sequencePlayback.d.ts',
  'src/internal/sequenceControllerFactoryState.ts',
  'dist/internal/sequenceControllerFactoryState.d.ts'
]);
for (const file of [
  ...files(path.join(root, 'packages/engine/src')),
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
      if (/^(?:src|dist)\/animation\//.test(resolved) && !relative.includes('/animation/'))
        throw new Error('M2.2: default engine acquired optional sequence logic: ' + relative);
      if (
        /^(?:src|dist)\/internal\/sequenceControllerFactoryState\.js$/.test(resolved) &&
        !sequenceFactoryImporters.has(relative)
      )
        throw new Error('M2.2: private sequence factory imported outside named modules: ' + relative);
      if (/^(?:src|dist)\/sequence\/sequenceTargetClaims\.js$/.test(resolved) && !sequenceClaimImporters.has(relative))
        throw new Error('M2.2: private sequence claims imported outside named modules: ' + relative);
    }
}
for (const file of [
  'packages/engine/src/sequence/sequenceTargetClaims.ts',
  'packages/engine/dist/sequence/sequenceTargetClaims.js',
  'packages/engine/src/internal/sequenceControllerFactoryState.ts',
  'packages/engine/dist/internal/sequenceControllerFactoryState.js',
  ...Object.keys({ ...m22SequenceLiteralClosure, ...sequenceResetLiteralClosure }).filter(file =>
    file.includes('/animation/')
  )
]) {
  if (
    /\b(?:setTimeout|setInterval|queueMicrotask|requestAnimationFrame|fetch|Worker|Date|performance)\b/.test(
      uiRead(file)
    ) ||
    /\bimport\s*\(/.test(uiRead(file))
  )
    throw new Error('M2.2: sequence controller acquired automatic host work: ' + file);
}
