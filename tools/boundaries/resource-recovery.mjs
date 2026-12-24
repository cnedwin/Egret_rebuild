// SPDX-License-Identifier: Apache-2.0
// Resource manifests, texture providers and Host resource recovery (M15).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { assetGroupStrip, root, sceneClauses, sceneEqual, sceneRead, sceneSurface } from './common.mjs';
import { m15ClauseKey, m15DeepClauses } from './named-imports.mjs';
import {
  m15ResourceEntries,
  m15SessionTypes,
  m15SharedHostTypes,
  m15UploadTypes,
  sharedForward
} from './rendering.mjs';
import { assetGroupSourceEntries } from './asset-group.mjs';
import { m15ResourceRecoveryLiteralClosure } from './closures.mjs';
// M15_RESOURCE_RECOVERY_BOUNDARY_BEGIN
// Additive semantic maintenance for the already selected optional assembly.
// Values continue through public entries; private product units are read as text.
const m15ResourceSurfaces = [
  [
    'contracts/resources',
    'packages/contracts/src/resources/index.ts',
    'packages/contracts/dist/resources/index',
    [
      'validateResourceBuildPlanDescription',
      'evaluateResourceBuildKeys',
      'validateResourceBuildDescription',
      'admitResourceManifest',
      'buildResourceManifest',
      'serializeResourceManifest',
      'isAdmittedResourceManifest',
      'getResourceManifestIdentityInputs',
      'inspectFontArtifact'
    ],
    [
      'ResourceBuildSourceEntry',
      'ResourceBuildPlanDescription',
      'ResourceBuildKeyEntry',
      'ResourceBuildKeyPlan',
      'ResourceBuildEntry',
      'ResourceBuildDescription',
      'ResourceManifestEntry',
      'AdmittedResourceManifest',
      'ResourceManifestDiagnosticCode',
      'ResourceManifestDiagnostic',
      'ResourceManifestResult',
      'ResourceManifestIdentityInputs'
    ],
    {
      './fontArtifact.js': { value: ['inspectFontArtifact'] },
      './manifestAdmission.js': {
        value: [
          'validateResourceBuildPlanDescription',
          'evaluateResourceBuildKeys',
          'validateResourceBuildDescription',
          'admitResourceManifest',
          'buildResourceManifest',
          'serializeResourceManifest',
          'isAdmittedResourceManifest',
          'getResourceManifestIdentityInputs'
        ]
      },
      '../ResourceManifest.js': {
        type: [
          'ResourceBuildSourceEntry',
          'ResourceBuildPlanDescription',
          'ResourceBuildKeyEntry',
          'ResourceBuildKeyPlan',
          'ResourceBuildEntry',
          'ResourceBuildDescription',
          'ResourceManifestEntry',
          'AdmittedResourceManifest',
          'ResourceManifestDiagnosticCode',
          'ResourceManifestDiagnostic',
          'ResourceManifestResult',
          'ResourceManifestIdentityInputs'
        ]
      }
    }
  ],
  [
    'project/resources',
    'packages/project/src/resources/index.ts',
    'packages/project/dist/resources/index',
    [
      'describeResourceBuild',
      'parseResourceManifest',
      'serializeResourceManifest',
      'describeContentRecipes',
      'bindContentArtifacts',
      'createContentAdoption'
    ],
    [
      'ResourceBuildPlanDescription',
      'ResourceBuildDescription',
      'ResourceBuildEntry',
      'ResourceManifestEntry',
      'AdmittedResourceManifest',
      'ContentProducer',
      'ContentOutputFile',
      'ContentOutput',
      'ContentBoundOutput',
      'ContentArtifactBinding',
      'ContentAdoptionOptions'
    ],
    {
      './manifest.js': { value: ['describeResourceBuild', 'parseResourceManifest', 'serializeResourceManifest'] },
      './content.js': {
        value: ['describeContentRecipes', 'bindContentArtifacts', 'createContentAdoption'],
        type: [
          'ContentProducer',
          'ContentOutputFile',
          'ContentOutput',
          'ContentBoundOutput',
          'ContentArtifactBinding',
          'ContentAdoptionOptions'
        ]
      },
      '@egret/contracts/resources': {
        type: [
          'ResourceBuildPlanDescription',
          'ResourceBuildDescription',
          'ResourceBuildEntry',
          'ResourceManifestEntry',
          'AdmittedResourceManifest'
        ]
      }
    }
  ],
  [
    'engine/resources',
    'packages/engine/src/resources.ts',
    'packages/engine/dist/resources',
    ['createManifestAssetBinding', 'createContentLoader', 'createFontContentLoader'],
    [
      'FontContentBinding',
      'FontContentAsset',
      'FontContentGroup',
      'FontContentLoader',
      'FontContentProviderFactory',
      'ManifestBinding',
      'ManifestAssetBinding',
      'ManifestAssetGroup',
      'ManifestGroupOptions',
      'ContentBinding',
      'ContentProviders',
      'ContentProviderFactory',
      'ContentGroup',
      'ContentLoader'
    ],
    {
      './content/fontContentLoader.js': { value: ['createFontContentLoader'] },
      './content/fontContentTypes.js': {
        type: [
          'FontContentBinding',
          'FontContentAsset',
          'FontContentGroup',
          'FontContentLoader',
          'FontContentProviderFactory'
        ]
      },
      './assets/manifestResourceState.js': { value: ['createManifestAssetBinding'] },
      './content/contentLoader.js': { value: ['createContentLoader'] },
      './content/contentTypes.js': {
        type: ['ContentBinding', 'ContentProviders', 'ContentProviderFactory', 'ContentGroup', 'ContentLoader']
      },
      './assets/manifestResourceTypes.js': {
        type: ['ManifestBinding', 'ManifestAssetBinding', 'ManifestAssetGroup', 'ManifestGroupOptions']
      }
    }
  ],
  [
    'engine/web/resources',
    'packages/engine/web/resources.ts',
    'packages/engine/dist/web/resources',
    [
      'createManifestByteSource',
      'createManifestTextureProvider',
      'createManifestContentLoader',
      'createManifestFontContentLoader'
    ],
    [
      'ManifestFontContentLoader',
      'ManifestByteSource',
      'ManifestByteSourceOptions',
      'ManifestByteSourceStatus',
      'ManifestTextureProvider',
      'ManifestTextureProviderStatus',
      'ManifestTextureProviderOptions',
      'ManifestContentLoader',
      'ManifestContentLoaderOptions'
    ],
    {
      './resources/ManifestFontContentLoader.js': {
        value: ['createManifestFontContentLoader'],
        type: ['ManifestFontContentLoader']
      },
      './resources/ManifestByteSource.js': {
        value: ['requireManifestByteSource', 'createManifestByteSource'],
        type: ['ManifestByteSource', 'ManifestByteSourceOptions', 'ManifestByteSourceStatus']
      },
      './resources/BrowserTextureProvider.js': {
        value: ['createManifestPngTextureProvider'],
        type: ['BrowserPngPorts', 'ManifestTextureProvider', 'ManifestTextureProviderStatus']
      },
      // The KTX2 images of a manifest: their provider, and the check of the option that lends it a transcoder.
      './resources/ManifestKtx2TextureProvider.js': {
        value: ['createManifestKtx2TextureProvider', 'emptyKtx2TextureStatus'],
        type: ['ManifestKtx2TextureProvider']
      },
      './ktx2/ktx2Textures.js': { value: ['readKtx2TextureOptions'] },
      './ktx2/BrowserKtx2.js': { type: ['Ktx2TextureOptions2D'] },
      '@egret/runtime': { value: ['EgretError'], type: ['AssetLoadContext', 'AssetRef', 'Scope', 'Texture'] },
      '@egret/engine': { type: ['Engine'] },
      '@egret/engine/resources': {
        value: ['createContentLoader'],
        type: ['ContentGroup', 'ContentLoader', 'ManifestGroupOptions']
      },
      '@egret/contracts/resources': { type: ['AdmittedResourceManifest'] }
    }
  ]
];
for (const [entry, source, stem, values, types, rules] of m15ResourceSurfaces) {
  const namespace = m15ResourceEntries.find(row => row[0] === entry)[1];
  if (!sceneEqual(Object.keys(namespace), values))
    throw new Error('M15: exact resource runtime surface mismatch: ' + entry);
  for (const file of [source, stem + '.d.ts', stem + '.js']) {
    const code = sceneRead(file),
      emitted = file.endsWith('.js');
    sceneSurface(code, file, values, emitted ? [] : types);
    sceneClauses(code, file, rules);
    if (entry !== 'engine/web/resources') {
      // These three facades are canonical re-exports, with no local substitute.
      for (const [target, ports] of Object.entries(rules)) {
        for (const name of ports.value ?? []) sharedForward(code, name, false, target, file);
        if (!emitted) for (const name of ports.type ?? []) sharedForward(code, name, true, target, file);
      }
      if (code.replace(/\bexport(?:\s+type)?\s*\{[^}]+\}\s*from\s*['"][^'"]+['"]\s*;?/g, '').trim())
        throw new Error('M15: resource barrel contains a local implementation: ' + file);
    } else {
      sharedForward(code, 'createManifestByteSource', false, './resources/ManifestByteSource.js', file);
      if (!emitted) {
        for (const name of ['ManifestByteSource', 'ManifestByteSourceOptions', 'ManifestByteSourceStatus'])
          sharedForward(code, name, true, './resources/ManifestByteSource.js', file);
        for (const name of ['ManifestTextureProvider', 'ManifestTextureProviderStatus'])
          sharedForward(code, name, true, './resources/BrowserTextureProvider.js', file);
      }
    }
    if (
      emitted &&
      types.some(name =>
        new RegExp('\\b' + name + '\\b').test(code.replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"/g, ''))
      )
    )
      throw new Error('M15: resource type runtime erasure mismatch: ' + file);
  }
}
// Whole-clause multiplicity is independent of the generic per-edge admission.
for (const [file, expectedClauses] of Object.entries(m15DeepClauses)) {
  const code = sceneRead(file);
  const actual = [
    ...code.matchAll(
      /\b(import|export)(\s+type)?\s*\{([^}]+)\}\s*from\s*['"](@egret\/contracts\/resources|#egret-manifest-resources|#egret-text-editor|@egret\/runtime\/ui|@egret\/runtime\/ui\/editing|@egret\/engine\/resources|@egret\/engine\/ui\/editing|@egret\/engine\/ui|@egret\/engine\/web\/keyboard|@egret\/engine\/web\/text-input|@egret\/engine)['"]/g
    )
  ].map(match => ({
    operation: match[1],
    kind: match[2] ? 'type' : 'value',
    members: match[3]
      .split(',')
      .map(member => member.trim().replace(/\s+/g, ' '))
      .filter(Boolean),
    target: match[4]
  }));
  if (!sceneEqual(actual.map(m15ClauseKey), expectedClauses.map(m15ClauseKey)))
    throw new Error('M15: exact named resource clause mismatch: ' + file);
}
// Pure metadata and the selected pure SHA unit cannot acquire browser/Node ports.
for (const file of Object.keys(m15ResourceRecoveryLiteralClosure).filter(
  file => file.startsWith('packages/contracts/') || file.startsWith('packages/project/')
)) {
  const raw = readFileSync(path.join(root, file), 'utf8'),
    code = assetGroupStrip(raw);
  if (
    /\b(?:fetch|crypto|TextEncoder|TextDecoder|HTMLElement|Document|Window|Navigator|NodeJS|GPUDevice)\b/.test(code) ||
    /\/\/\/\s*<reference\s+(?:lib\s*=\s*["']dom(?:\.iterable)?["']|types\s*=\s*["']node["'])/i.test(raw)
  )
    throw new Error('M15: resource metadata acquired a host dependency: ' + file);
}
const m15ErasedLeaves = [
  ['packages/contracts/src/ResourceManifest.ts', 'packages/contracts/dist/ResourceManifest', m15ResourceSurfaces[0][4]],
  [
    'packages/engine/src/assets/manifestResourceTypes.ts',
    'packages/engine/dist/assets/manifestResourceTypes',
    ['ManifestBinding', 'ManifestAssetBinding', 'ManifestAssetGroup', 'ManifestGroupOptions']
  ],
  [
    'packages/engine/src/content/contentTypes.ts',
    'packages/engine/dist/content/contentTypes',
    ['ContentBinding', 'ContentProviders', 'ContentProviderFactory', 'ContentGroup', 'ContentLoader']
  ],
  [
    'packages/engine/web/shared/sharedDeviceSession.ts',
    'packages/engine/dist/web/shared/sharedDeviceSession',
    [...m15SessionTypes, 'SharedTextureStatus']
  ],
  [
    'packages/engine/web/shared/sharedFrameUpload.ts',
    'packages/engine/dist/web/shared/sharedFrameUpload',
    m15UploadTypes
  ]
];
for (const [source, stem, types] of m15ErasedLeaves) {
  for (const file of [source, stem + '.d.ts']) sceneSurface(sceneRead(file), file, [], types);
  if (sceneRead(stem + '.js').replace(/\s+/g, '') !== 'export{};')
    throw new Error('M15: metadata type module contains runtime behavior: ' + stem);
}
const m15HostFacades = ['webgpu', 'webgl2'];
for (const stem of m15HostFacades)
  for (const [directory, suffix] of [
    ['web', '.ts'],
    ['dist/web', '.d.ts'],
    ['dist/web', '.js']
  ]) {
    const file = 'packages/engine/' + directory + '/' + stem + suffix,
      code = sceneRead(file);
    if (suffix === '.js') {
      if (
        m15SharedHostTypes.some(name => new RegExp('\\b' + name + '\\b').test(code)) ||
        /['"]\.\/(?:sharedDeviceSession|sharedFrameUpload)\.js['"]/.test(code)
      )
        throw new Error('M15: shared Host types acquired a runtime edge: ' + file);
    } else {
      for (const name of m15SessionTypes) sharedForward(code, name, true, './shared/sharedDeviceSession.js', file);
      for (const name of m15UploadTypes) sharedForward(code, name, true, './shared/sharedFrameUpload.js', file);
    }
  }
const m15PublicSourceFiles = [
  ...new Set([
    ...Object.values(assetGroupSourceEntries),
    'packages/engine/src/layout.ts',
    'packages/engine/web/text.ts',
    'packages/engine/web/input.ts',
    'packages/engine/web/image.ts',
    'packages/engine/web/webgl2.ts',
    'packages/project/src/spine/index.ts',
    'packages/project/src/atlas/index.ts'
  ])
];
const m15PrivateNames = [
  'createManifestGroupOwner',
  'ManifestGroupOwner',
  'ManifestGroupContext',
  'ManifestBindingState',
  'requireManifestBinding',
  'requireManifestAssetRef',
  'manifestBindingBrand',
  'manifestBindingValue',
  'manifestGroupBrand',
  'requireManifestByteSource',
  'ManifestPngOwner',
  'ManifestPngJob',
  'ManifestPngProviderOptions',
  'createManifestPngTextureProvider',
  'collectPreparedSharedFrameContent',
  'collectDetachedSharedFrameContent',
  'BitmapCaptureView',
  'sharedFrameUploadBrand',
  'SharedHostResourceCurrent',
  'SharedPageCopyDiagnostics2D',
  'RetentionResourceGauges',
  'RetentionLedgerDiagnostics',
  'NativeUnknownDiagnostics',
  'GLNativeResourceDiagnostics',
  'ManifestByteSourceCounters',
  'ManifestTextureProviderCounters'
];
// Preserve only the four established erased text forwards; later M15 ports stay named.
const m15RetainedTextTypeStars = {
  'packages/runtime/src/text/index.ts': './types.js',
  'packages/runtime/dist/text/index.d.ts': './types.js',
  'packages/engine/src/text.ts': '@egret/runtime/text',
  'packages/engine/dist/text.d.ts': '@egret/runtime/text'
};
for (const source of m15PublicSourceFiles) {
  const stem = source
    .replace('/src/', '/dist/')
    .replace('/web/', '/dist/web/')
    .replace('/rendering/', '/dist/rendering/')
    .replace(/\.ts$/, '');
  for (const file of [source, stem + '.js', stem + '.d.ts']) {
    const code = sceneRead(file);
    let wildcardRemainder = code;
    if (Object.hasOwn(m15RetainedTextTypeStars, file)) {
      const retained = [...code.matchAll(/\bexport\s+type\s*\*\s+from\s*['"]([^'"]+)['"]\s*;?/g)];
      if (retained.length !== 1 || retained[0][1] !== m15RetainedTextTypeStars[file])
        throw new Error('M15: retained text type wildcard mismatch: ' + file);
      wildcardRemainder = code.replace(retained[0][0], '');
    }
    if (/\bexport\s*(?:type\s*)?\*/.test(wildcardRemainder))
      throw new Error('M15: public wildcard export forbidden: ' + file);
    const exported =
      [...code.matchAll(/\bexport(?:\s+type)?\s*\{([^}]+)\}/g)].map(match => match[1]).join('\n') +
      '\n' +
      [...code.matchAll(/\bexport\s+(?:declare\s+)?(?:type|interface|function|const|let|var|class|enum)\s+(\w+)/g)]
        .map(match => match[1])
        .join('\n');
    for (const name of m15PrivateNames)
      if (new RegExp('\\b' + name + '\\b').test(exported))
        throw new Error('M15: private resource/candidate authority exported: ' + file + '/' + name);
    if (
      source !== 'packages/engine/web/resources.ts' &&
      ['ManifestByteSourceStatus', 'ManifestTextureProvider', 'ManifestTextureProviderStatus'].some(name =>
        new RegExp('\\b' + name + '\\b').test(exported)
      )
    )
      throw new Error('M15: manifest diagnostics leaked outside the selected resource entry: ' + file);
    if (
      !m15HostFacades.some(name => source === 'packages/engine/web/' + name + '.ts') &&
      (m15SharedHostTypes.some(name => new RegExp('\\b' + name + '\\b').test(code)) ||
        /['"][^'"]*\/(?:sharedDeviceSession|sharedFrameUpload)\.js['"]/.test(code))
    )
      throw new Error('M15: shared Host metadata leaked outside exact optional entries: ' + file);
  }
}
// Ordinary PNG assembly has only an erased edge to manifest ownership.
for (const [file, names] of [
  ['packages/engine/web/resources/BrowserTextureProvider.ts', ['ManifestPngOwner', 'ManifestPngJob']],
  ['packages/engine/dist/web/resources/BrowserTextureProvider.d.ts', ['ManifestPngOwner']]
]) {
  const code = sceneRead(file),
    clauses = [...code.matchAll(/\bimport(\s+type)?\s*\{([^}]+)\}\s*from\s*['"]\.\/ManifestByteSource\.js['"]/g)];
  if (
    clauses.length !== 1 ||
    !clauses[0][1] ||
    !sceneEqual(
      clauses[0][2].split(',').map(name => name.trim()),
      names
    )
  )
    throw new Error('M15: ordinary PNG manifest dependency must remain erased: ' + file);
}
if (
  /\bManifestByteSource\b|['"]\.\/ManifestByteSource\.js['"]/.test(
    sceneRead('packages/engine/dist/web/resources/BrowserTextureProvider.js')
  )
)
  throw new Error('M15: ordinary PNG runtime acquired manifest source dependency');
const m15EngineDeclaration = sceneRead('packages/engine/dist/core/Engine.d.ts').replace(/\s+/g, '');
for (const signature of [
  'capturePreparedSharedFrame(ticket:BitmapBindingTicket,options:SharedFrameOptions2D):SharedRenderFrame2D;',
  'createManifestGroup(scope:Scope,manifest:AdmittedResourceManifest,roots:readonlystring[],bindings:readonlyManifestBinding[],options?:ManifestGroupOptions):ManifestAssetGroup;'
])
  if (m15EngineDeclaration.split(signature).length !== 2)
    throw new Error('M15: exact Engine optional resource/candidate method mismatch');
for (const file of ['packages/runtime/src/sharedFrameCapture.ts', 'packages/runtime/dist/sharedFrameCapture.d.ts']) {
  const code = sceneRead(file);
  if (
    !/export\s+(?:declare\s+)?function\s+collectSharedFrameContent\s*\(\s*stage\s*:\s*Stage\s*\)\s*:\s*CapturedSharedContent2D\b/.test(
      code
    )
  )
    throw new Error('M15: public shared traversal acquired candidate authority: ' + file);
}
// M15_RESOURCE_RECOVERY_BOUNDARY_END
