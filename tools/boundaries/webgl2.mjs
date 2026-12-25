// SPDX-License-Identifier: Apache-2.0
// The WebGL2 entry (M14): its runtime facade, its forwarded types and the native methods its Host captures.
import path from 'node:path';
import { files, root, sceneEqual, sceneGraphEdges, sceneRead } from './common.mjs';
import {
  m15SharedHostTypeClauses,
  meshPrivate,
  privateBounds,
  privateCapture,
  privateCoordinates,
  privateSharedGPU,
  privateSharedModules,
  privateTexturedGPU,
  texturedPrivate
} from './rendering.mjs';
import { assetGroupPrivateNames, assetGroupPublicTypes, assetGroupSourceEntries } from './asset-group.mjs';
// Separate explicit entries do not exempt any earlier private authority guard.

// Names no optional facade may publish.
const sceneForbiddenNames = [
  ...privateSharedGPU,
  ...meshPrivate,
  ...texturedPrivate,
  ...privateTexturedGPU,
  ...privateCapture,
  ...privateCoordinates,
  ...privateBounds,
  ...assetGroupPublicTypes,
  'AssetGroupOperations',
  ...assetGroupPrivateNames,
  'packMeshGeometry3D',
  'PackedMeshGeometry3D',
  'MeshPacking3DError',
  'getMeshPacking3DErrorOrigin',
  'B1BuiltinProtocol',
  'getBuiltinB1Protocol',
  'isBuiltinB1Protocol',
  'createB1WebGPUHostInternal'
];
// M14_WEBGL2_BOUNDARY_BEGIN
const glValues = ['createSharedWebGL2Host'];
const glTypes = [
  'SharedWebGL2HostOptions',
  'SharedWebGL2PageBatching',
  'SharedWebGL2Host',
  'SharedWebGL2HostStatus',
  'SharedWebGL2Readback',
  'WebGL2HostState',
  'WebGL2HostErrorCode',
  'WebGL2HostFailure',
  'WebGL2HostDiagnostic',
  'WebGL2HostStatus'
];
const glLayerTypes = [
  'SharedLayerWebGL2Host',
  'SharedWebGL2Layer2D',
  'SharedWebGL2LayerEffect2D',
  'SharedWebGL2LayerPlacement2D',
  'SharedWebGL2LayerStatus'
];
const glTimingTypes = [
  'SharedWebGL2FrameTiming',
  'SharedWebGL2TimingPhase',
  'SharedWebGL2TimingSample',
  'SharedWebGL2StartupTiming'
];
const glTimingClause = 'export type { ' + glTimingTypes.join(', ') + " } from './webgl2/webgl2Types.js';";
const hasGLTiming = /\bmeasureSharedFrames\?\s*:\s*boolean\s*;/.test(
  sceneRead('packages/engine/web/webgl2/sharedWebGL2Options.ts')
);
const glFacade = await import('@egret/engine/webgl2');
const glHostModule = await import(new URL('../../packages/engine/dist/web/webgl2/WebGL2Host.js', import.meta.url));
if (
  !sceneEqual(Object.keys(glFacade), glValues) ||
  !sceneEqual(Object.keys(glHostModule), glValues) ||
  glFacade.createSharedWebGL2Host !== glHostModule.createSharedWebGL2Host
)
  throw new Error('M14: exact WebGL2 runtime facade mismatch');
const glFacadeRules = [
  [
    'webgl2',
    "export { createSharedWebGL2Host } from './webgl2/WebGL2Host.js';",
    "export type { SharedWebGL2HostOptions, SharedWebGL2PageBatching } from './webgl2/sharedWebGL2Options.js'; export type { SharedWebGL2Host, SharedWebGL2HostStatus, SharedWebGL2Readback, WebGL2HostState, WebGL2HostErrorCode, WebGL2HostFailure, WebGL2HostDiagnostic, WebGL2HostStatus } from './webgl2/webgl2Types.js';"
  ]
];
for (const [stem, valueClause, typeClauses] of glFacadeRules) {
  for (const [directory, suffix] of [
    ['web', '.ts'],
    ['dist/web', '.js'],
    ['dist/web', '.d.ts']
  ]) {
    const file = 'packages/engine/' + directory + '/' + stem + suffix;
    const currentTypes =
      stem === 'webgl2'
        ? typeClauses.replace('SharedWebGL2Host,', 'SharedWebGL2Host,' + glLayerTypes.join(',') + ',')
        : typeClauses;
    const timingTypes = stem === 'webgl2' && hasGLTiming ? glTimingClause : '';
    const expected = (
      valueClause + (suffix === '.js' ? '' : currentTypes + timingTypes + m15SharedHostTypeClauses)
    ).replace(/\s+/g, '');
    if (sceneRead(file).replace(/\s+/g, '') !== expected)
      throw new Error('M14: exact WebGL2 forwarding/type erasure mismatch: ' + file);
  }
}
const glModuleNames = [
  'webgl2',
  'WebGL2Host',
  'webgl2Types',
  'webgl2Native',
  'sharedWebGL2Options',
  'sharedWebGL2Arena',
  'sharedWebGL2Shaders',
  'webgl2LayerState',
  'webgl2Shading',
  'sharedWebGL2CustomShaders'
];
const glPrivateNames = [
  'SharedGLHost',
  'GLNativeKind',
  'GLNativeOwner',
  'GLNativeSession',
  'glFailure',
  'isGLFailure',
  'SharedWebGL2Configuration',
  'admitSharedWebGL2Options',
  'SharedWebGL2ArenaStrides',
  'SharedWebGL2ArenaPlan',
  'SharedWebGL2ArenaOwner',
  'qualifySharedWebGL2Alignment',
  'planSharedWebGL2Arenas',
  'checkSharedWebGL2ArenaCapacity',
  'sharedWebGL2VertexSource',
  'sharedWebGL2FragmentSource',
  'sharedWebGL2ResolveVertexSource',
  'sharedWebGL2ResolveFragmentSource',
  'sharedWebGL2BlendFactors',
  'sharedWebGL2LayerVertexSource',
  'sharedWebGL2LayerFragmentSource',
  'sharedWebGL2LayerEffectFragmentSource',
  'createWebGL2LayerProgram',
  'readWebGL2LayerEffect',
  'readWebGL2LayerPlacement'
];
const glOtherEntryFiles = [
  ...Object.entries(assetGroupSourceEntries).map(([name, source]) => [name, source]),
  ['engine/layout', 'packages/engine/src/layout.ts'],
  ['engine/web/input', 'packages/engine/web/input.ts'],
  ['engine/web/image', 'packages/engine/web/image.ts'],
  ['project/spine', 'packages/project/src/spine/index.ts'],
  ['project/atlas', 'packages/project/src/atlas/index.ts']
];
for (const [entry, source] of glOtherEntryFiles) {
  const emitted = source
    .replace('/src/', '/dist/')
    .replace('/web/', '/dist/web/')
    .replace('/rendering/', '/dist/rendering/')
    .replace(/\.ts$/, '');
  const text = [sceneRead(source), sceneRead(emitted + '.js'), sceneRead(emitted + '.d.ts')].join('\n');
  for (const name of [...glValues, ...glTypes, ...glLayerTypes, ...glTimingTypes, ...glPrivateNames, ...glModuleNames])
    if (new RegExp('\\b' + name + '\\b').test(text))
      throw new Error('M14: explicit-only WebGL2 name leaked: ' + entry + '/' + name);
}
for (const [entry, values, stem] of [['webgl2', glFacade, 'packages/engine/dist/web/webgl2']]) {
  const text = sceneRead(stem + '.d.ts') + '\n' + sceneRead(stem + '.js');
  for (const name of [...sceneForbiddenNames, ...privateSharedModules])
    if (name in values || new RegExp('\\b' + name + '\\b').test(text))
      throw new Error('M14: retained private authority leaked: ' + entry + '/' + name);
}
// Literal lists are reviewed policy, not a graph learned from product files.
// Keep duplicate clauses: source type edges and runtime edges have separate counts.
const glEdges = (statics, dynamics = []) =>
  [...statics.map(target => ['static', target]), ...dynamics.map(target => ['dynamic', target])].sort((a, b) =>
    JSON.stringify(a).localeCompare(JSON.stringify(b))
  );
const m14WebGL2LiteralClosure = {
  'packages/engine/web/webgl2/sharedWebGL2Arena.ts': glEdges([
    '../../rendering/ownedPreparationFailure2D.js',
    '../../rendering/packSharedDraws2D.js',
    './shared/sharedSubmissionStorage2D.js'
  ]),
  'packages/engine/dist/web/webgl2/sharedWebGL2Arena.js': glEdges([
    '../../rendering/ownedPreparationFailure2D.js',
    './shared/sharedSubmissionStorage2D.js'
  ]),
  'packages/engine/dist/web/webgl2/sharedWebGL2Arena.d.ts': glEdges(['../../rendering/packSharedDraws2D.js']),
  'packages/engine/web/webgl2/sharedWebGL2Shaders.ts': glEdges(['@egret/contracts']),
  'packages/engine/dist/web/webgl2/sharedWebGL2Shaders.js': glEdges([]),
  'packages/engine/dist/web/webgl2/sharedWebGL2Shaders.d.ts': glEdges(['@egret/contracts']),
  'packages/engine/web/webgl2/webgl2LayerState.ts': glEdges([
    './webgl2/sharedWebGL2Options.js',
    './webgl2/sharedWebGL2Shaders.js',
    './webgl2/webgl2Native.js',
    './webgl2/webgl2Native.js',
    './webgl2/webgl2Types.js'
  ]),
  'packages/engine/dist/web/webgl2/webgl2LayerState.js': glEdges([
    './webgl2/sharedWebGL2Shaders.js',
    './webgl2/webgl2Native.js'
  ]),
  'packages/engine/dist/web/webgl2/webgl2LayerState.d.ts': glEdges([
    './webgl2/sharedWebGL2Options.js',
    './webgl2/webgl2Native.js',
    './webgl2/webgl2Types.js'
  ]),
  // Custom 2D shaders. The Host alone loads the first module, and that module alone the templates.
  'packages/engine/web/webgl2/webgl2Shading.ts': glEdges([
    '@egret/contracts',
    '../../rendering/packSharedDraws2D.js',
    '../../rendering/prepareSharedDraws2D.js',
    '../../rendering/sharedEffects2D.js',
    '../../rendering/sharedShading2D.js',
    '../shared/sharedDeviceSession.js',
    '../shared/sharedScreenReads2D.js',
    './sharedWebGL2Arena.js',
    './sharedWebGL2Arena.js',
    './sharedWebGL2CustomShaders.js',
    './sharedWebGL2CustomShaders.js',
    './sharedWebGL2Shaders.js',
    './webgl2Native.js'
  ]),
  'packages/engine/dist/web/webgl2/webgl2Shading.js': glEdges([
    '../../rendering/sharedShading2D.js',
    '../shared/sharedScreenReads2D.js',
    './sharedWebGL2Arena.js',
    './sharedWebGL2CustomShaders.js',
    './sharedWebGL2Shaders.js'
  ]),
  'packages/engine/dist/web/webgl2/webgl2Shading.d.ts': glEdges([
    '@egret/contracts',
    '../../rendering/packSharedDraws2D.js',
    '../../rendering/prepareSharedDraws2D.js',
    '../../rendering/sharedEffects2D.js',
    '../shared/sharedDeviceSession.js',
    '../shared/sharedScreenReads2D.js',
    './sharedWebGL2Arena.js',
    './sharedWebGL2CustomShaders.js',
    './webgl2Native.js'
  ]),
  'packages/engine/web/webgl2/sharedWebGL2CustomShaders.ts': glEdges([
    '@egret/contracts',
    '../../rendering/sharedShading2D.js',
    './sharedWebGL2Shaders.js'
  ]),
  'packages/engine/dist/web/webgl2/sharedWebGL2CustomShaders.js': glEdges([
    '../../rendering/sharedShading2D.js',
    './sharedWebGL2Shaders.js'
  ]),
  'packages/engine/dist/web/webgl2/sharedWebGL2CustomShaders.d.ts': glEdges(['@egret/contracts'])
};
const glTargets = new Set(glModuleNames.flatMap(name => ['web/' + name + '.js', 'dist/web/' + name + '.js']));
const glClosureFiles = new Set(
  glModuleNames.flatMap(name => [
    'packages/engine/web/' + name + '.ts',
    'packages/engine/dist/web/' + name + '.js',
    'packages/engine/dist/web/' + name + '.d.ts'
  ])
);
for (const directory of ['src', 'rendering', 'web', 'dist'])
  for (const file of files(path.join(root, 'packages/engine', directory))) {
    if (!/\.(?:ts|js)$/.test(file)) continue;
    const relative = path.relative(root, file).split(path.sep).join('/'),
      code = sceneRead(relative);
    for (const [kind, imported] of sceneGraphEdges(code)) {
      if (!imported.startsWith('.')) continue;
      const target = path
        .relative(path.join(root, 'packages/engine'), path.resolve(path.dirname(file), imported))
        .split(path.sep)
        .join('/');
      // BrowserGame alone may load the optional backend at runtime, only when chosen.
      if (['web/webgl2.js', 'dist/web/webgl2.js'].includes(target)) {
        if (
          kind === 'dynamic' &&
          ['packages/engine/web/game/BrowserGame.ts', 'packages/engine/dist/web/game/BrowserGame.js'].includes(relative)
        )
          continue;
        // Exactly these public option/result types are erased. Neither declaration grants runtime backend admission.
        const typeContracts = {
          'packages/engine/web/game/BrowserGame.ts': [
            '../webgl2.js',
            'SharedWebGL2StartupTiming, SharedWebGL2PageBatching'
          ],
          'packages/engine/dist/web/game/BrowserGame.d.ts': [
            '../webgl2.js',
            'SharedWebGL2StartupTiming, SharedWebGL2PageBatching'
          ],
          'packages/engine/web/world3d/overlay3D.ts': ['../webgl2.js', 'SharedWebGL2PageBatching'],
          'packages/engine/dist/web/world3d/overlay3D.d.ts': ['../webgl2.js', 'SharedWebGL2PageBatching']
        };
        const contract = typeContracts[relative];
        if (
          kind === 'static' &&
          contract &&
          imported === contract[0] &&
          sceneGraphEdges(code).filter(([edgeKind, edgeTarget]) => edgeKind === 'static' && edgeTarget === imported)
            .length === 1 &&
          code
            .replace(/\s+/g, '')
            .includes(('import type { ' + contract[1] + " } from '" + imported + "';").replace(/\s+/g, ''))
        )
          continue;
      }
      if (glTargets.has(target) && !glClosureFiles.has(relative))
        throw new Error('M14: WebGL2 module imported outside exact optional closure: ' + relative);
    }
  }
const glNativeMethods = [
  'getContextAttributes',
  'getError',
  'isContextLost',
  'getParameter',
  'getShaderPrecisionFormat',
  'getFramebufferAttachmentParameter',
  'checkFramebufferStatus',
  'bindFramebuffer',
  'bindBuffer',
  'bufferData',
  'bufferSubData',
  'getBufferSubData',
  'readPixels',
  'shaderSource',
  'attachShader',
  'getShaderParameter',
  'getProgramParameter',
  'getShaderInfoLog',
  'getProgramInfoLog',
  'getUniformBlockIndex',
  'getActiveUniformBlockParameter',
  'getUniformIndices',
  'getActiveUniforms',
  'getUniformLocation',
  'useProgram',
  'clientWaitSync',
  'activeTexture',
  'bindTexture',
  'bindRenderbuffer',
  'bindVertexArray',
  'bindSampler',
  'bindBufferRange',
  'enable',
  'disable',
  'colorMask',
  'depthMask',
  'depthFunc',
  'frontFace',
  'clearDepth',
  'clearColor',
  'clear',
  'viewport',
  'scissor',
  'depthRange',
  'blendEquationSeparate',
  'blendFuncSeparate',
  'pixelStorei',
  'texParameteri',
  'texStorage2D',
  'texSubImage2D',
  'compressedTexSubImage2D',
  'renderbufferStorage',
  'framebufferTexture2D',
  'framebufferRenderbuffer',
  'drawBuffers',
  'readBuffer',
  'compileShader',
  'linkProgram',
  'detachShader',
  'uniformBlockBinding',
  'uniform1i',
  'uniform1f',
  'uniform2f',
  'enableVertexAttribArray',
  'disableVertexAttribArray',
  'vertexAttribPointer',
  'vertexAttribDivisor',
  'drawArrays',
  'drawElements',
  'flush'
];
const glNativeKinds = ['Buffer', 'Texture', 'Renderbuffer', 'Framebuffer', 'Shader', 'Program', 'VertexArray', 'Sync'];
for (const file of ['packages/engine/web/webgl2/webgl2Native.ts', 'packages/engine/dist/web/webgl2/webgl2Native.js']) {
  const code = sceneRead(file),
    typed = file.endsWith('.ts');
  for (const [name, expected] of [
    ['METHODS', glNativeMethods],
    ['KINDS', glNativeKinds]
  ]) {
    const rows = [
      ...code.matchAll(
        new RegExp(
          '\\bconst\\s+' +
            name +
            '(?:\\s*:\\s*readonly\\s+GLNativeKind\\[\\])?\\s*=\\s*\\[([^\\]]*)\\](?:\\s+as\\s+const)?\\s*;',
          'g'
        )
      )
    ];
    const literal = rows[0]?.[1],
      actual = literal === undefined ? [] : [...literal.matchAll(/'([^']+)'/g)].map(match => match[1]);
    if (
      rows.length !== 1 ||
      literal.replace(/'[^']*'|\s|,/g, '') ||
      JSON.stringify(actual) !== JSON.stringify(expected) ||
      (code.match(new RegExp('\\b' + name + '\\b', 'g')) ?? []).length !== 2
    )
      throw new Error('M14: finite native method/kind list mismatch: ' + file + '/' + name);
  }
  // The existing post-call gate follows one fixed scalar observation of the original
  // texSubImage2D or compressedTexSubImage2D return: four bytes a pixel of RGBA8, one of
  // 4 x 4 blocks of 16 bytes. No new native lookup or invocation is allowed.
  const texel = "const texel=name==='texSubImage2D'?4:name==='compressedTexSubImage2D'?1:0;";
  const pageWriteObservation =
    'if(texel&&this.diagnostics){const state=this.diagnostics,bytes=' +
    (typed ? '(args[4] as number)*(args[5] as number)*texel;' : 'args[4]*args[5]*texel;') +
    'if(state.totals.pageWriteCalls===Number.MAX_SAFE_INTEGER||bytes>Number.MAX_SAFE_INTEGER-state.totals.pageWriteBytes)state.saturated=true;' +
    'state.totals.pageWriteCalls=Math.min(Number.MAX_SAFE_INTEGER,state.totals.pageWriteCalls+1);' +
    'state.totals.pageWriteBytes=Math.min(Number.MAX_SAFE_INTEGER,state.totals.pageWriteBytes+bytes);}';
  const capturePrefix =
    "for(const name of [...METHODS,...KINDS.flatMap(kind=>[kind==='Sync'?'fenceSync':'create'+kind,'delete'+kind])]){" +
    (typed
      ? 'const candidate=(context as unknown as Record<string,unknown>)[name];'
      : 'const candidate=context[name];') +
    "gate();if(typeof candidate!=='function')throw new TypeError(name);";
  const signature = typed ? ' as (...args:unknown[])=>unknown;' : ';';
  const timingCapture =
    'const raw=candidate.bind(context)' +
    signature +
    'this.calls.set(name,raw);' +
    texel +
    'const call=timing&&texel?' +
    (typed ? '(...args:unknown[]):unknown=>' : '(...args)=>') +
    '{const start=this.recordOwners?this.startTiming():undefined;' +
    "try{return raw(...args);}finally{this.finishTiming('texture-upload',start);}}:raw;";
  const ordinaryCapture = 'const call=candidate.bind(context)' + signature + 'this.calls.set(name,call);' + texel;
  const capture =
    capturePrefix +
    (hasGLTiming ? timingCapture : ordinaryCapture) +
    'Object.defineProperty(captured,name,{value:' +
    (typed ? '(...args:unknown[]):unknown=>' : '(...args)=>') +
    // The gate before a call may go by the state where synchronous code has asked already; the one after asks.
    '{gate(true);const value=call(...args);' +
    pageWriteObservation +
    'gate();return value;}});}';
  if (
    code.replace(/\s+/g, '').split(capture.replace(/\s+/g, '')).length !== 2 ||
    /\bReflect\b|\bObject\s*\.\s*(?:keys|values|entries|getOwnPropertyNames|getOwnPropertyDescriptors|getPrototypeOf)\s*\(|\bfor\s*\([^)]*\bin\b|\b(?:eval|Function)\s*\(/.test(
      code
    )
  )
    throw new Error('M14: finite native capture block mismatch: ' + file);
}
// M14_WEBGL2_BOUNDARY_END

export { glEdges, hasGLTiming, m14WebGL2LiteralClosure };
