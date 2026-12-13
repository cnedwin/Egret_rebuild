// SPDX-License-Identifier: Apache-2.0
// This inventory describes the Web adapter. Availability of a binding cannot prove gameplay parity.
const SUPPORTED_EGRET_MEMBERS = new Set([
  'DisplayObject',
  'DisplayObjectContainer',
  'Sprite',
  'Shape',
  'Bitmap',
  'BitmapFillMode',
  'TextField',
  'BitmapText',
  'BitmapFont',
  'Texture',
  'BitmapData',
  'SpriteSheet',
  'RenderTexture',
  'MovieClip',
  'MovieClipDataFactory',
  'MovieClipEvent',
  'Point',
  'Rectangle',
  'Matrix',
  'Event',
  'EventDispatcher',
  'TouchEvent',
  'TextEvent',
  'FocusEvent',
  'TimerEvent',
  'ProgressEvent',
  'IOErrorEvent',
  'EventPhase',
  'Timer',
  'Tween',
  'Ease',
  'Sound',
  'HttpRequest',
  'HttpMethod',
  'HttpResponseType',
  'URLLoader',
  'URLRequest',
  'URLVariables',
  'URLLoaderDataFormat',
  'URLRequestMethod',
  'URLRequestHeader',
  'WebSocket',
  'ImageLoader',
  'ByteArray',
  'Endian',
  'ColorMatrixFilter',
  'BlurFilter',
  'GlowFilter',
  'DropShadowFilter',
  'BitmapFilterQuality',
  'BlendMode',
  'GradientType',
  'CapsStyle',
  'JointStyle',
  'HorizontalAlign',
  'VerticalAlign',
  'TextFieldType',
  'TextFieldInputType',
  'HtmlTextParser',
  'StageScaleMode',
  'OrientationMode',
  'RuntimeType',
  'Capabilities',
  'MainContext',
  'HashObject',
  'ExternalInterface',
  'localStorage',
  'callLater',
  'setTimeout',
  'clearTimeout',
  'setInterval',
  'clearInterval',
  'getTimer',
  'startTick',
  'stopTick',
  'ticker',
  'lifecycle',
  'registerClass',
  'getDefinitionByName',
  'getQualifiedClassName',
  'getQualifiedSuperclassName',
  'registerImplementation',
  'getImplementation',
  'is',
  'createMap',
  'log',
  'warn',
  'error'
]);

const SUPPORTED_EUI_MEMBERS = new Set([
  'Component',
  'Skin',
  'Group',
  'UILayer',
  'DataGroup',
  'List',
  'TabBar',
  'ViewStack',
  'Panel',
  'Scroller',
  'ItemRenderer',
  'Image',
  'Rect',
  'Label',
  'EditableText',
  'TextInput',
  'BitmapLabel',
  'Button',
  'ToggleButton',
  'CheckBox',
  'ToggleSwitch',
  'RadioButton',
  'RadioButtonGroup',
  'Range',
  'SliderBase',
  'HSlider',
  'VSlider',
  'ScrollBarBase',
  'HScrollBar',
  'VScrollBar',
  'ProgressBar',
  'ArrayCollection',
  'BasicLayout',
  'HorizontalLayout',
  'VerticalLayout',
  'TileLayout',
  'ScrollPolicy',
  'Direction',
  'Theme',
  'Watcher',
  'Binding',
  'UIEvent',
  'ItemTapEvent',
  'CollectionEvent',
  'CollectionEventKind',
  'PropertyEvent',
  'registerCustomComponent',
  'registerPrecompiledSkins'
]);

const SUPPORTED_RES_MEMBERS = new Set([
  'loadConfig',
  'loadGroup',
  'isGroupLoaded',
  'createGroup',
  'getGroupByName',
  'getResourceInfo',
  'hasRes',
  'getRes',
  'getResAsync',
  'getResByUrl',
  'destroyRes',
  'setMaxLoadingThread',
  'addEventListener',
  'removeEventListener',
  'ResourceEvent',
  'ResourceItem',
  'profile'
]);

const SUPPORTED_DB_MEMBERS = new Set(['EgretFactory', 'EventObject']);
const SUPPORTED_PARTICLE_MEMBERS = new Set(['ParticleSystem', 'GravityParticleSystem']);

const API_SUGGESTIONS = Object.freeze({
  'egret.Geolocation': {
    action: 'Replace with standard browser `navigator.geolocation` via a host service adapter.',
    egret7Equivalent: 'navigator.geolocation'
  },
  'egret.DeviceOrientation': {
    action: 'Replace with standard browser `DeviceOrientationEvent` listener.',
    egret7Equivalent: "window.addEventListener('deviceorientation', ...)"
  },
  'egret.Motion': {
    action: 'Replace with standard browser `DeviceMotionEvent` listener.',
    egret7Equivalent: "window.addEventListener('devicemotion', ...)"
  },
  'egret.Video': {
    action: 'Migrate full-screen/inline video playback to `@egret/engine/web/video` (`createBrowserVideo`).',
    egret7Equivalent: '@egret/engine/web/video'
  },
  'egret.Graphics': {
    action: 'Create an `egret.Sprite` or `egret.Shape` and draw through its `graphics` property.',
    egret7Equivalent: 'egret.Sprite.graphics'
  },
  'egret.Stage': {
    action: 'Read `this.stage` after `egret.Event.ADDED_TO_STAGE` or use the stage owned by the game.',
    egret7Equivalent: 'egret.MainContext.instance.stage'
  },
  'egret.MovieClipData': {
    action: 'Load the movie data and atlas, then call `generateMovieClipData(name)` on a MovieClipDataFactory.',
    egret7Equivalent: 'egret.MovieClipDataFactory'
  },
  'egret.SoundChannel': {
    action: 'Use the playback channel returned by `sound.play()`.',
    egret7Equivalent: 'egret.Sound.play'
  },
  'egret.tween': {
    action: 'Rewrite classic timeline groups as explicit chains with `egret.Tween.get(target)`.',
    egret7Equivalent: 'egret.Tween / egret.Ease'
  },
  'egret.CustomFilter': {
    action:
      'Custom WebGL1 GLSL fragment shaders from Egret 5 cannot run directly on WebGL2/WebGPU; port to `RenderEffect2D` or `SharedMaterial2D`.',
    egret7Equivalent: 'DisplayObject.renderEffect / createSharedMaterial2D'
  }
});

const typeNames = new Set([
  'egret.MovieClipData',
  'egret.SoundChannel',
  'egret.Graphics',
  'egret.IHashObject',
  'egret.IEventDispatcher',
  'egret.Stage',
  'eui.IAssetAdapter',
  'eui.IThemeAdapter',
  'RES.PromiseTaskReporter',
  'dragonBones.ArmatureDisplay',
  'dragonBones.EgretArmatureDisplay'
]);

const bindings = new Map([
  ['egret', SUPPORTED_EGRET_MEMBERS],
  ['eui', SUPPORTED_EUI_MEMBERS],
  ['RES', SUPPORTED_RES_MEMBERS],
  ['dragonBones', SUPPORTED_DB_MEMBERS],
  ['particle', SUPPORTED_PARTICLE_MEMBERS]
]);
export const namespaces = new Set([...bindings.keys(), 'wx', 'egret3d']);
export const isClassicType = name => typeNames.has(name);

const deepGaps = new Map();
function missing(parent, keys, action) {
  for (const key of keys) deepGaps.set(parent + '.' + key, action);
}
missing(
  'egret.Event',
  ['ADDED', 'REMOVED', 'RENDER', 'ENDED', 'LEAVE_STAGE'],
  'Handle this lifecycle explicitly. Stage attachment events do not cover every parent change.'
);
for (const axis of ['HorizontalAlign', 'VerticalAlign'])
  missing(
    'egret.' + axis,
    ['JUSTIFY', 'CONTENT_JUSTIFY'],
    'Compute the target positions and available size in the layout instead of relying on this alignment constant.'
  );
missing(
  'egret.Event',
  ['create', 'release', 'dispatchEvent'],
  'Use an explicit event and dispatch it on the target. Avoid depending on the old event pool.'
);
missing(
  'egret.MainContext',
  ['DEVICE_PC', 'DEVICE_MOBILE'],
  'Select an input policy using capabilities from the host.'
);
missing('egret.BitmapText', ['EMPTY_FACTOR'], 'Measure spaces against the selected bitmap font.');
missing(
  'egret.MovieClipEvent',
  ['dispatchMovieClipEvent'],
  'Dispatch the corresponding clip event from the timeline adapter.'
);
missing(
  'RES.ResourceEvent',
  ['CONFIG_LOAD_ERROR'],
  'Handle loadConfig failures directly and dispatch an application event if needed.'
);
for (const event of ['CollectionEvent', 'ItemTapEvent', 'UIEvent'])
  missing(
    'eui.' + event,
    ['dispatch' + event],
    'Use the public control or collection operation that causes this event or implement a matching dispatch adapter.'
  );

const switches = new Map([
  ['eui', 'theme'],
  ['dragonBones', 'bones'],
  ['particle', 'particle']
]);
const engineRequirements = new Map([
  ['egret.BitmapFont', 'bitmapfont'],
  ['egret.BitmapText', 'bitmapfont'],
  ['eui.BitmapLabel', 'bitmapfont'],
  ['egret.TextFieldType.INPUT', 'textInput'],
  ['eui.TextInput', 'textInput'],
  ['eui.EditableText', 'textInput']
]);
export const requiredFeature = symbol => engineRequirements.get(symbol);
const actions = new Map([
  ['theme', 'Declare the eui module and supply its theme, including an empty theme for a code-only UI.'],
  ['bones', 'Supply the DragonBones resource triples with --bones or --auto-bones.'],
  ['particle', 'Declare the particle module in egretProperties.json.']
]);
const surfaceTest = 'tests/cli/egret-migrate-compatibility-surface.test.mjs';
const uiTest = 'tests/fixtures/egret-migrate-dynamic-ui/verify.mjs';

export function classicFamily(properties) {
  const { engineVersion: v, compilerVersion: c, egret_version: wing } = properties ?? {};
  if (wing === '5.0.15' && v === undefined && c === undefined) return 'wing-5.0.15';
  if (['5.1.7', '5.1.9'].includes(v) && c === v) return '5.1';
  if (typeof v === 'string' && typeof c === 'string') {
    if (/^5\.2\.\d+$/.test(v) && /^5\.2\.\d+$/.test(c)) return '5.2';
    if (/^5\.3\.\d+$/.test(v) && c === v) return '5.3';
  }
  return 'unrecognized';
}

const sourceRequirements = new Map([
  ['eraser-only', 'Use eraser-lobby or eraser-table with the original Wing 5.0.14 repository.'],
  ['wing-5.0.15', 'Use egret_version 5.0.15 without engineVersion or compilerVersion.'],
  ['5.1', 'Both engineVersion and compilerVersion must name the same 5.1.7 or 5.1.9 release.'],
  ['5.2', 'Both engineVersion and compilerVersion must name 5.2.x releases.'],
  ['5.3', 'Match engineVersion and compilerVersion, then review the script inventory and HTML bootstrap.'],
  ['unrecognized', 'No general classic Web conversion profile matches this version.']
]);

function describe(symbol) {
  const [ns, member, ...rest] = symbol.split('.');
  if (deepGaps.has(symbol))
    return {
      symbol,
      observedIn: '5.2.7',
      binding: false,
      status: 'unsupported',
      category: 'api',
      suggestedAction: deepGaps.get(symbol),
      egret7Equivalent: 'Project adapter',
      evidence: [surfaceTest]
    };
  if (ns === 'wx')
    return {
      symbol,
      binding: false,
      status: 'adapter-needed',
      category: 'platform-sdk',
      suggestedAction: 'Guard wx calls and provide a browser fallback for this platform service.',
      egret7Equivalent: 'Project-specific platform adapter'
    };
  if (ns === 'egret3d')
    return {
      symbol,
      binding: false,
      status: 'unsupported',
      category: 'api-3d',
      suggestedAction: 'Port the scene to the Egret 7 World3D API.',
      egret7Equivalent: '@egret/3d (World3D / play3d)'
    };
  if (symbol === 'egret.ExternalInterface')
    return {
      symbol,
      binding: true,
      status: 'adapter-needed',
      requires: ['externalChannel'],
      category: 'host-bridge',
      suggestedAction: 'Supply externalChannel to launchLegacyWeb for host bridge calls.',
      egret7Equivalent: 'launchLegacyWeb({ externalChannel })',
      evidence: [surfaceTest]
    };
  if (symbol === 'egret.TextFieldType.INPUT')
    return {
      symbol,
      binding: true,
      status: 'conditional',
      requires: [requiredFeature(symbol)],
      evidence: [surfaceTest],
      suggestedAction: 'Supply the browser text input port before focusing an editable field.'
    };
  if (!rest.length && bindings.get(ns)?.has(member)) {
    const requires = [switches.get(ns), requiredFeature(symbol)].filter(Boolean);
    const evidence = [surfaceTest];
    if (['eui.ViewStack', 'eui.TabBar', 'eui.List'].includes(symbol)) evidence.push(uiTest);
    return { symbol, binding: true, status: requires.length ? 'conditional' : 'binding', requires, evidence };
  }
  const hint = API_SUGGESTIONS[symbol];
  const typeOnly = typeNames.has(symbol);
  return {
    symbol,
    binding: false,
    status: hint || typeOnly ? 'unsupported' : 'unknown',
    category: 'api',
    ...(typeOnly ? { typeOnly } : {}),
    suggestedAction:
      hint?.action ??
      {
        eui: 'Register a custom EUI component or use a supported control.',
        RES: 'Replace custom analyzers with RES.getResAsync or RES.loadGroup where possible.',
        dragonBones: 'Map the animation to the supported EgretFactory and EventObject bindings.',
        particle: 'Check whether GravityParticleSystem can replace this particle class.'
      }[ns] ??
      'Verify the exact member and provide a project binding via provideBindings if needed.',
    egret7Equivalent: hint?.egret7Equivalent ?? 'Review required'
  };
}

const catalog = new Map();
for (const [ns, members] of bindings)
  for (const name of members) {
    const symbol = ns + '.' + name;
    catalog.set(symbol, describe(symbol));
  }
for (const name of [...typeNames, ...Object.keys(API_SUGGESTIONS), ...deepGaps.keys(), ...engineRequirements.keys()])
  catalog.set(name, describe(name));

const deepParents = new Set(
  [...catalog.keys()].filter(name => name.split('.').length === 3).map(name => name.slice(0, name.lastIndexOf('.')))
);

export function compatibilityReport({ sourceVersion, symbol } = {}) {
  if (
    (sourceVersion !== undefined && !/^5\.\d+\.\d+$/.test(sourceVersion)) ||
    (symbol !== undefined &&
      (!/^[$_\p{ID_Start}][$_\p{ID_Continue}]*(?:\.[$_\p{ID_Start}][$_\p{ID_Continue}]*)+$/u.test(symbol) ||
        !namespaces.has(symbol.split('.')[0])))
  ) {
    throw Object.assign(new Error('Use a 5.x.y source version and a qualified legacy API name.'), {
      code: 'MIGRATE_ARGUMENTS'
    });
  }
  const family =
    sourceVersion === '5.0.14'
      ? 'eraser-only'
      : classicFamily(
          sourceVersion === '5.0.15'
            ? { egret_version: sourceVersion }
            : { engineVersion: sourceVersion, compilerVersion: sourceVersion }
        );
  return {
    schemaVersion: 1,
    target: '7.2.4',
    host: 'web',
    scope:
      'Adapter names and selected known gaps only. Check actual declarations with inspect and the exact bundle with convert.',
    ...(sourceVersion
      ? { source: { version: sourceVersion, family, requirements: sourceRequirements.get(family) } }
      : { profiles: Object.fromEntries(sourceRequirements) }),
    entries: symbol ? [describe(symbol)] : [...catalog.keys()].sort().map(describe)
  };
}

// Keep the lexical and semantic front ends on the same decision table.
export function reviewUse({ ns, member, suffix = [], dynamicSuffix = false, file, line, column }, selection) {
  const position = { file, line, column };
  const name = ns + '.' + member;
  if (member === undefined || (dynamicSuffix && !suffix.length && deepParents.has(name))) {
    const receiver = member === undefined ? ns : name;
    return {
      ...(member === undefined ? {} : { hit: name }),
      issue: {
        ...position,
        severity: 'adapter-needed',
        category: 'dynamic-api',
        symbol: receiver + '[*]',
        suggestedAction: 'List the possible keys at this lookup and verify each binding on the target host.',
        egret7Equivalent: 'checkLegacyBindings from @egret/migrate/coverage'
      }
    };
  }
  const child = suffix.length ? name + '.' + suffix[0] : undefined;
  const rule = catalog.get(child) ?? catalog.get(name) ?? describe(name);
  if (rule.status === 'binding' || rule.status === 'conditional') {
    const key = switches.get(ns);
    const missing =
      selection && key && (key === 'particle' ? !selection.modules?.includes('particle') : !selection[key]);
    if (!missing) return { hit: name, featureUse: rule.symbol !== name ? rule.symbol : undefined };
    return {
      hit: name,
      issue: {
        ...position,
        severity: 'adapter-needed',
        symbol: name,
        category: 'binding-disabled',
        suggestedAction: actions.get(key),
        egret7Equivalent: 'Enable the ' + key + ' binding'
      }
    };
  }
  const { symbol, category, suggestedAction, egret7Equivalent, status } = rule;
  return {
    issue: {
      ...position,
      symbol,
      category,
      suggestedAction,
      egret7Equivalent,
      severity: status === 'adapter-needed' ? status : 'unsupported',
      ...(status === 'unknown' ? { unverified: true } : {})
    }
  };
}
