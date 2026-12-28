// SPDX-License-Identifier: Apache-2.0
/**
 * What the names of Egret 5 mean in the code of a game: which of its events, classes, calls and values tell of something
 * that a player notices, and which only tie the parts of the program together. `rewrite/sources.mjs` reads with it.
 */
import path from 'node:path';
import { findFilters } from '../../shaders/find.mjs';

/** A table that is written by kinds, for whoever asks by name. */
export const byName = table =>
  new Map(Object.entries(table).flatMap(([kind, names]) => names.split(' ').map(name => [name, kind])));

/** Nothing at all. */
export const NEVER = /(?!)/;

/** What an event of the engine stands for in the game. */
const EVENTS = byName({
  press: 'TOUCH_TAP LINK CLOSING',
  touch: 'TOUCH_BEGIN TOUCH_MOVE TOUCH_END TOUCH_CANCEL TOUCH_RELEASE_OUTSIDE',
  choose: 'ITEM_TAP',
  change: 'CHANGE CHANGING CHANGE_START CHANGE_END THROW',
  input: 'FOCUS_IN FOCUS_OUT',
  mouse: 'MOUSE_MOVE MOUSE_OVER MOUSE_OUT ROLL_OVER ROLL_OUT MOUSE_WHEEL',
  frame: 'ENTER_FRAME',
  timer: 'TIMER TIMER_COMPLETE',
  screen: 'ORIENTATION_CHANGE',
  background: 'ACTIVATE DEACTIVATE',
  sound: 'SOUND_COMPLETE',
  frames: 'FRAME_LABEL',
  bones: 'FRAME_EVENT SOUND_EVENT ANIMATION_FRAME_EVENT BONE_FRAME_EVENT SOUND'
});
const INNER_EVENTS = byName({
  lifecycle:
    'ADDED_TO_STAGE REMOVED_FROM_STAGE ADDED REMOVED RENDER RESIZE MOVE LEAVE_STAGE CREATION_COMPLETE COLLECTION_CHANGE PROPERTY_CHANGE',
  loading:
    'COMPLETE CONFIG_COMPLETE CONFIG_LOAD_ERROR GROUP_COMPLETE GROUP_LOAD_ERROR GROUP_PROGRESS ITEM_LOAD_ERROR IO_ERROR PROGRESS HTTP_STATUS CONNECT CLOSE SOCKET_DATA',
  end: 'LOOP_COMPLETE ENDED START FADE_IN FADE_IN_COMPLETE FADE_OUT FADE_OUT_COMPLETE MOVEMENT_FRAME_EVENT'
});
/** The names of the engine, and one that its tools put on the page. */
const ENGINE = /^(?:egret|eui|RES|dragonBones|particle|tiled|JSONParseClass)$/;
/** The modules that came with Egret 5. Every other one is a library of somebody else. */
const ENGINE_MODULES = new Set([
  'egret',
  'eui',
  'gui',
  'res',
  'assetsmanager',
  'tween',
  'game',
  'socket',
  'dragonbones',
  'particle',
  'tiled',
  'promise',
  'mouse'
]);

/** The sources of a project, and which of the declarations that TypeScript reads came with the engine. */
function filesOf(ts, { owner, modules }) {
  const config = ts.sys.fileExists(path.join(owner, 'tsconfig.json'))
      ? ts.readConfigFile(path.join(owner, 'tsconfig.json'), ts.sys.readFile).config
      : { include: ['src', 'libs'] },
    parsed = ts.parseJsonConfigFileContent(config ?? {}, ts.sys, owner);
  const declarations = isWanted =>
      modules
        .filter(one => one.from && isWanted(ENGINE_MODULES.has(one.module.toLowerCase())))
        .map(one => path.resolve(one.from.replace(/(?:\.web)?(?:\.min)?\.js$/, '.d.ts')))
        .filter(file => ts.sys.fileExists(file)),
    engine = new Set(declarations(isEngine => isEngine));
  return {
    files: [...new Set([...parsed.fileNames, ...declarations(() => true)])],
    options: parsed.options,
    isOfficial: file =>
      engine.has(path.resolve(file)) || ENGINE_MODULES.has(/\/libs\/modules\/([^/]+)\//.exec(file)?.[1].toLowerCase()),
    // The project has these folders beside its sources. One of the same name among them holds sources too.
    isBeside: file => /^(?:libs|bin-debug|bin-release|scripts|template)\/|(?:^|\/)node_modules\//.test(file)
  };
}

/** The kind of a class, from the engine class it goes back to. */
function kindOf(bases) {
  const engine = bases.find(name => ENGINE.test(name.split('.')[0])) ?? '';
  if (engine === 'eui.ItemRenderer') return 'row';
  if (/^eui\.(?:Component|Group|Panel|UILayer|Scroller|ViewStack)$/.test(engine)) return 'view';
  if (engine.startsWith('eui.')) return 'control';
  if (/^egret\.(?:DisplayObjectContainer|Sprite|Shape|Bitmap|TextField|DisplayObject|MovieClip)$/.test(engine))
    return 'view';
  return 'code';
}

/** What an answered event means to a player: a kind, and whether it only ties parts of the program together. */
function meaningOf({ name, of }, { type, on, isControl }) {
  const kind = EVENTS.get(name);
  if (kind === 'change' && type === 'eui.Scroller') return { kind: 'scroll' };
  // A model of the game that tells of a change is no control that the player moves.
  if (kind === 'change' && type && !isControl()) return { kind: 'message', inner: true };
  if (kind) return { kind };
  if (name === 'RESIZE' && on && (type === 'egret.Stage' || /\bstage$/i.test(on))) return { kind: 'screen' };
  if (name === 'COMPLETE' && /^dragonBones\.|\.(?:Tween\w+|MovieClip)$/.test(`${type} ${of}`))
    return { kind: 'end', inner: true };
  return INNER_EVENTS.has(name) ? { kind: INNER_EVENTS.get(name), inner: true } : undefined;
}

export const EGRET5_WORDS = {
  ...{ engine: ENGINE, modules: new Map(), filesOf, kindOf, meaningOf, findShaders: findFilters },
  /** The methods that take an event and the function that answers it. */
  listens: /^(?:addEventListener|once)$/,
  /** The engine writes its event TOUCH_TAP as `touchTap`. */
  eventName: text => text.replace(/([a-z\d])([A-Z])/g, '$1_$2').toUpperCase(),
  /** Whether a player moves a thing of these classes. One that the engine does not know may be one. */
  isControl: names =>
    !names.some(name => ENGINE.test(name.split('.')[0])) ||
    names.some(name => /^(?:eui\.|egret\.(?!EventDispatcher|HashObject))/.test(name)),
  /** What a `new` of an engine class says about the game. */
  made: [
    [/^egret\.(?:Glow|DropShadow|Blur|ColorMatrix)Filter$/, 'filter'],
    [/^egret\.CustomFilter$/, 'shader'],
    [/^egret\.(?:HttpRequest|WebSocket|URLLoader|ImageLoader)$/, 'request'],
    [/^egret\.Timer$/, 'timer'],
    [/^egret\.RenderTexture$/, 'capture'],
    [/^egret\.Video$/, 'video'],
    [/^egret\.Sound$/, 'sound'],
    [/^egret\.(?:MovieClip|MovieClipDataFactory)$/, 'frames'],
    [/^egret\.(?:Geolocation|DeviceOrientation|Motion)$/, 'sensor'],
    [/^eui\.(?:TextInput|EditableText)$/, 'input'],
    [/^particle\.\w*System$/, 'particles'],
    [/^tiled\.TMXTilemap$/, 'map']
  ],
  /** What a call of an engine function says about the game. */
  called: [
    [/^egret\.tween\.TweenGroup\.play$/, 'motion'],
    [/^egret\.Graphics\.(?:begin|draw|line|curve|cubic|moveTo|arc)/, 'drawing'],
    [/^egret\.RenderTexture\.drawToTexture$/, 'capture'],
    [/^egret\.(?:Sound\.(?:play|load)|SoundChannel\.stop)$/, 'sound'],
    [/^egret\.Video\.(?:play|load)$/, 'video'],
    [/^egret\.MovieClip\.(?:play|gotoAndPlay|gotoAndStop)$/, 'frames'],
    [/^dragonBones\.\w+\.(?:play\w*|fadeIn\w*|gotoAnd\w+)$/, 'bones'],
    [/^particle\.\w+\.start$/, 'particles'],
    [/^tiled\.TMXUtils\.create$/, 'map'],
    [/^egret\.localStorage\./, 'save'],
    [/^egret\.set(?:Timeout|Interval)$/, 'timer'],
    [/^egret\.startTick$/, 'frame'],
    [/^(?:egret\.)?ExternalInterface\./, 'sdk'],
    [
      /^RES\.getResByUrl$|^egret\.(?:HttpRequest|URLLoader|ImageLoader|WebSocket)\.(?:open|load|connect\w*)$/,
      'request'
    ],
    [/^egret\.(?:web\.)?getOption$/, 'option'],
    [/^egret\.registerFontMapping$/, 'font'],
    [/^egret\.Stage\.setContentSize$/, 'screen']
  ],
  innerCalled: [
    [/\.callLater$/, 'later'],
    [/^RES\.(?:loadConfig|loadGroup|createGroup|loadTheme|getResAsync|destroyRes|registerAnalyzer)$/, 'loading'],
    [/^dragonBones\.\w+\.(?:parse|build|add)\w+$/, 'loading'],
    [/^egret\.(?:getDefinitionByName|getQualified\w+|is|hasDefinition)$/, 'reflection']
  ],
  /** Bones that the game keeps without saying what they are. */
  untyped: [[/\.animation\.(?:play|fadeIn|gotoAnd\w+)$/, 'bones']],
  /** The call that begins a motion. All that is chained to it belongs to the motion. */
  motion: /^egret\.Tween\.get$/,
  /** The calls that play a sound which has no name there. Whoever gave it is the one who plays it. */
  plays: NEVER,
  /** What draws lots and what reads the clock, beside what the browser has for that. */
  ...{ chance: NEVER, clock: NEVER },
  /** The calls that read a table of the game. */
  table: /^RES\.getRes/,
  /** What is read from the engine and changes how the game behaves. */
  read: [
    [/^egret\.Capabilities\.languages?$/, 'language'],
    [/^egret\.Capabilities\./, 'platform']
  ],
  readNames: /^(?:languages?|os|isMobile|runtimeType|engineVersion|supportVersion|renderMode)$/,
  /** What is set and says something about the game: by the name of the property, by its name in the engine, by its value. */
  set: byName({
    mask: 'mask scrollRect',
    blend: 'blendMode',
    capture: 'cacheAsBitmap',
    screen: 'orientation scaleMode',
    filter: 'filters',
    input: 'maxChars restrict inputType displayAsPassword',
    rule: 'labelFunction'
  }),
  setIn: [
    [/^egret\.SoundChannel\.volume$/, 'sound'],
    [/^egret\.Stage\.(?:frameRate|maxTouches)$/, 'screen'],
    [/^egret\.lifecycle\.on(?:Pause|Resume)$/, 'background'],
    [/^dragonBones\.(?:Slot|Animation|Armature)\.\w+$/, 'bones']
  ],
  setTo: [[/^egret\.TextField\.type = .*input/i, 'input']],
  /** The properties that hold words for the player. */
  shown: /^(?:text|label|prompt)$/,
  /** Names that stand alone and say what the game runs on. */
  flags: NEVER,
  /** Decorators that only tell the editor of the engine something. */
  decorators: NEVER,
  /** What the engine calls by its name in a class that is built upon one of its own. */
  calledByEngine: () => undefined,
  /** Classes that only fit the engine to a project. */
  adapters: /\beui\.I(?:Asset|Theme)Adapter\b/,
  /** What a class does because of the class it goes back to. */
  ofClass: bases =>
    bases.includes('eui.Panel')
      ? [['touch', 'eui.Panel: the player drags it by its moveArea and closes it with its closeButton']]
      : []
};
