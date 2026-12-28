// SPDX-License-Identifier: Apache-2.0
/**
 * What the names of Cocos Creator 3.8 mean in the scripts of a game: which of its events, classes, calls and values tell
 * of something that a player notices, and which only tie the parts of the program together. `rewrite/sources.mjs` reads
 * with it. What the engine exports is called as in `cc.Node`, after `cc.d.ts`.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { byName, NEVER } from '../egret5/vocabulary.mjs';

/** In the package that is installed, this module is a part of `cli.mjs`. */
const DECLARATIONS = fileURLToPath(
  new URL(import.meta.url.endsWith('/cli.mjs') ? './origins/cocos3/cc.d.ts' : './cc.d.ts', import.meta.url)
);

/** What an event of the engine stands for in the game. */
const EVENTS = byName({
  press: 'CLICK CLICKED',
  touch: 'TOUCH_START TOUCH_MOVE TOUCH_END TOUCH_CANCEL',
  change: 'TOGGLE SLIDE',
  scroll:
    'SCROLL_BEGAN SCROLLING SCROLL_ENDED SCROLL_ENG_WITH_THRESHOLD SCROLL_TO_TOP SCROLL_TO_BOTTOM SCROLL_TO_LEFT SCROLL_TO_RIGHT BOUNCE_TOP BOUNCE_BOTTOM BOUNCE_LEFT BOUNCE_RIGHT TOUCH_UP PAGE_TURNING',
  input: 'EDITING_DID_BEGAN EDITING_DID_ENDED EDITING_RETURN TEXT_CHANGED',
  mouse: 'MOUSE_DOWN MOUSE_MOVE MOUSE_UP MOUSE_WHEEL MOUSE_ENTER MOUSE_LEAVE',
  key: 'KEY_DOWN KEY_PRESSING KEY_UP GAMEPAD_INPUT GAMEPAD_CHANGE HANDLE_INPUT',
  sensor: 'DEVICEMOTION',
  collide:
    'BEGIN_CONTACT END_CONTACT PRE_SOLVE POST_SOLVE ON_TRIGGER_ENTER ON_TRIGGER_STAY ON_TRIGGER_EXIT ON_COLLISION_ENTER ON_COLLISION_STAY ON_COLLISION_EXIT',
  frame:
    'EVENT_BEGIN_FRAME EVENT_END_FRAME EVENT_BEFORE_UPDATE EVENT_AFTER_UPDATE EVENT_BEFORE_DRAW EVENT_AFTER_DRAW EVENT_BEFORE_PHYSICS EVENT_AFTER_PHYSICS',
  screen: 'WINDOW_RESIZE ORIENTATION_CHANGE FULLSCREEN_CHANGE CANVAS_RESIZE DESIGN_RESOLUTION_CHANGED',
  background: 'EVENT_HIDE EVENT_SHOW EVENT_PAUSE EVENT_RESUME EVENT_CLOSE',
  sound: 'ENDED',
  video: 'COMPLETED',
  bones: 'FRAME_EVENT SOUND_EVENT'
});
const INNER_EVENTS = byName({
  lifecycle:
    'TRANSFORM_CHANGED SIZE_CHANGED ANCHOR_CHANGED COLOR_CHANGED CHILD_ADDED CHILD_REMOVED PARENT_CHANGED NODE_DESTROYED LAYER_CHANGED SIBLING_ORDER_CHANGED ACTIVE_CHANGED ACTIVE_IN_HIERARCHY_CHANGED MOBILITY_CHANGED COMPONENT_ADDED COMPONENT_REMOVED',
  loading:
    'EVENT_BEFORE_SCENE_LOADING EVENT_BEFORE_SCENE_LAUNCH EVENT_AFTER_SCENE_LAUNCH EVENT_GAME_INITED EVENT_ENGINE_INITED EVENT_RENDERER_INITED EVENT_RESTART EVENT_LOW_MEMORY META_LOADED READY_TO_PLAY ERROR',
  end: 'PLAY STOP PAUSE RESUME LASTFRAME FINISHED STARTED PLAYING PAUSED STOPPED START COMPLETE LOOP_COMPLETE FADE_IN FADE_IN_COMPLETE FADE_OUT FADE_OUT_COMPLETE'
});

/** What an answered event means to a player: a kind, and whether it only ties parts of the program together. */
function meaningOf({ name, of }, { type }) {
  // What the game sends round by itself may be called like an event of the engine.
  if (!of && type && !type.startsWith('cc.')) return { kind: 'message', inner: true };
  if (EVENTS.has(name)) return { kind: EVENTS.get(name) };
  return INNER_EVENTS.has(name) ? { kind: INNER_EVENTS.get(name), inner: true } : undefined;
}

/** The scripts of a project, with the names of the engine beside them. */
function filesOf(ts, { owner, roots, scripts }) {
  const at = file => path.join(owner, file),
    { config } = ts.sys.fileExists(at('tsconfig.json')) ? ts.readConfigFile(at('tsconfig.json'), ts.sys.readFile) : {},
    // An import may give the address that the editor has for a folder.
    addresses = Object.fromEntries(roots.map(({ folder, url }) => [`${url}/*`, [`${folder}/*`]]));
  return {
    files: [DECLARATIONS, ...scripts.map(at)],
    options: {
      ...{ target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, experimentalDecorators: true },
      moduleResolution: ts.ModuleResolutionKind.Bundler ?? ts.ModuleResolutionKind.NodeJs,
      ...{ baseUrl: owner, paths: { ...config?.compilerOptions?.paths, ...addresses } }
    },
    isOfficial: file => path.resolve(file) === DECLARATIONS,
    isBeside: file => !scripts.includes(file)
  };
}

/** The kind of a class, from the engine class it goes back to. */
function kindOf(bases) {
  if (bases.some(name => /^cc\.(?:UIRenderer|Button|Slider|ProgressBar|ScrollView|EditBox|Layout|Widget)$/.test(name)))
    return 'control';
  return bases.includes('cc.Component') ? 'view' : 'code';
}

/** What the engine calls in every frame, and what it calls when a script comes and goes. */
const FRAMES = /^(?:update|lateUpdate)$/,
  LIFECYCLE = /^(?:__preload|onLoad|start|onEnable|onDisable|onDestroy)$/;

export const COCOS3_WORDS = {
  ...{ engine: /^cc$/, filesOf, kindOf, meaningOf, findShaders: () => [] },
  modules: new Map([
    ['cc', 'cc'],
    ['cc/env', 'cc.env']
  ]),
  /** The methods that take an event and the function that answers it. */
  listens: /^(?:on|once|addEventListener)$/,
  /** The engine writes its event TOUCH_START as `touch-start`. */
  eventName: text =>
    text
      .replace(/([a-z\d])([A-Z])/g, '$1_$2')
      .replaceAll('-', '_')
      .toUpperCase(),
  /** What a `new` of an engine class says about the game. */
  made: [
    [/^cc\.Tween$/, 'motion'],
    [/^cc\.RenderTexture$/, 'capture']
  ],
  /** What a call of an engine function says about the game. */
  called: [
    [/^cc\.Animation\.(?:play|crossFade)$|^cc\.AnimationState\.(?:play|setTime)$/, 'motion'],
    [/^cc\.animation\.AnimationController\.setValue$/, 'motion'],
    [/^cc\.Graphics\.(?!clear|close)/, 'drawing'],
    [/^cc\.AudioSource\.(?:play|playOneShot|pause|stop)$/, 'sound'],
    [/^cc\.VideoPlayer\.(?:play|pause|resume|stop)$/, 'video'],
    [/^cc\.sp\.Skeleton\.(?:set|add|clear)\w+$/, 'bones'],
    [/^cc\.dragonBones\.(?:ArmatureDisplay\.playAnimation|Animation\.(?:play|stop|fadeIn|goto\w+))$/, 'bones'],
    [/^cc\.ParticleSystem\.(?:play|stop)$|^cc\.ParticleSystem2D\.(?:reset|stop)System$/, 'particles'],
    [/^cc\.Tiled(?:Map|Layer|ObjectGroup|Tile)\./, 'map'],
    [/^cc\.Component\.schedule(?:Once)?$|^cc\.Scheduler\.schedule$/, 'timer'],
    [/^cc\.Director\.(?:loadScene|runScene\w*)$|^cc\.AssetManager\.Bundle\.loadScene$/, 'scene'],
    [/^cc\.(?:RigidBody\w*|PhysicsSystem\w*)\.\w+$/, 'collide'],
    [/^cc\.(?:ScrollView|PageView)\.scrollTo\w+$/, 'scroll'],
    [/^cc\.EditBox\.(?:focus|setFocus|blur)$/, 'input'],
    [/^cc\.Material\.setProperty$/, 'shader'],
    [/^cc\.View\.(?:set\w+|resize\w+)$|^cc\.screen\.(?:request|exit)?[fF]ullScreen$/, 'screen'],
    [/^cc\.View\.get\w+$|^cc\.sys\.getSafeAreaRect$/, 'screen'],
    [/^cc\.Input\.setAccelerometer\w+$/, 'sensor'],
    [/^cc\.AssetManager\.loadRemote$/, 'request'],
    [/^cc\.sys\.get(?:NetworkType|BatteryLevel)$/, 'platform'],
    [/^cc\.native\./, 'sdk'],
    [/^cc\.sys\.openURL$|^cc\.Game\.(?:end|restart)$/, 'page']
  ],
  innerCalled: [
    [/^cc\.instantiate$|^cc\.NodePool\.get$/, 'spawn'],
    [/^cc\.AssetManager\.|^cc\.Director\.preloadScene$/, 'loading'],
    [/^cc\.(?:Director|Game)\.\w+PersistRootNode$/, 'lifecycle']
  ],
  untyped: [],
  /** The call that begins a motion. All that is chained to it belongs to the motion. */
  motion: /^cc\.tween$/,
  /** The calls that play a sound which has no name there. Whoever gave it is the one who plays it. */
  plays: /^cc\.AudioSource\.play(?:OneShot)?$/,
  /** What draws lots and what reads the clock, beside what the browser has for that. */
  ...{ chance: /^cc\.random\w*$/, clock: /^cc\.sys\.now$|^cc\.Director\.getTotalTime$/ },
  /** The calls that read a table of the game. */
  table: /^cc\.AssetManager\.Bundle\.(?:load|loadDir|get)$/,
  /** What is read from the engine and changes how the game behaves. */
  read: [
    [/^cc\.sys\.language(?:Code)?$/, 'language'],
    [/^cc\.sys\.|^cc\.env\./, 'platform'],
    [/^cc\.screen\./, 'screen']
  ],
  readNames:
    /^(?:language(?:Code)?|platform|os|osVersion|osMainVersion|browserType|browserVersion|isNative|isMobile|isBrowser|windowSize|devicePixelRatio|resolution|orientation)$/,
  /** What is set and says something about the game: by the name of the property, by its name in the engine, by its value. */
  set: new Map(),
  setIn: [
    [/^cc\.AudioSource\.(?:clip|loop|volume|currentTime)$/, 'sound'],
    [/^cc\.AnimationState\.(?:speed|time|wrapMode|repeatCount|delay)$/, 'motion'],
    [/^cc\.sp\.Skeleton\.(?:animation|loop|timeScale|paused)$|^cc\.dragonBones\.\w+\.\w+$/, 'bones'],
    [/^cc\.TiledMap\.tmxAsset$|^cc\.TiledTile\.(?:x|y|grid)$/, 'map'],
    [/^cc\.(?:UI|Mesh)Renderer\.(?:customMaterial|material)$/, 'shader'],
    [/^cc\.Sprite\.grayscale$/, 'filter'],
    [/^cc\.Mask\./, 'mask'],
    [/^cc\.(?:RigidBody\w*|PhysicsSystem\w*)\./, 'collide'],
    [/^cc\.EditBox\.(?:placeholder|maxLength|inputMode|inputFlag|returnType)$/, 'input'],
    [/^cc\.EventHandler\.handler$/, 'press'],
    [/^cc\.Game\.frameRate$/, 'screen'],
    [/^cc\.WebView\.url$/, 'page']
  ],
  setTo: [],
  /** The properties that hold words for the player. */
  shown: /^(?:string|placeholder)$/,
  /** Names that stand alone and say what the game runs on. */
  flags:
    /^(?:JSB|NATIVE|HTML5|MINIGAME|WECHAT|WECHAT_MINI_PROGRAM|BYTEDANCE|XIAOMI|ALIPAY|TAOBAO|TAOBAO_MINIGAME|OPPO|VIVO|HUAWEI|HONOR|MIGU|COCOSPLAY|OPEN_HARMONY|ANDROID|IOS|MAC|WINDOWS|LINUX|OHOS|RUNTIME_BASED)$/,
  /** Decorators that only tell the editor of the engine something. */
  decorators:
    /(?:^|\.)(?:ccclass|property|menu|help|icon|type|integer|float|string|boolean|visible|editable|serializable|formerlySerializedAs|displayName|displayOrder|tooltip|group|range|rangeMin|rangeMax|rangeStep|slide|multiline|readOnly|radian|unit|override|requireComponent|disallowMultiple|disallowAnimation|executionOrder|executeInEditMode|playOnFocus|inspector|uniqueId)$/,
  /** What the engine calls by its name in a class that is built upon one of its own. */
  calledByEngine: (name, bases) =>
    !bases.includes('cc.Component')
      ? undefined
      : FRAMES.test(name)
        ? { kind: 'frame' }
        : LIFECYCLE.test(name)
          ? { kind: 'lifecycle', inner: true }
          : undefined,
  /** Classes that only fit the engine to a project. */
  adapters: NEVER,
  /** What a class does because of the class it goes back to. */
  ofClass: () => []
};
