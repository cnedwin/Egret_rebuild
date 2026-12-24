// SPDX-License-Identifier: Apache-2.0
/**
 * Reads the TypeScript of a classic Egret project and lists what the game does: its classes, and inside each of them the
 * presses it answers, its rules, motions, timers, sounds, saves, requests, effects, texts and calls to other companies'
 * scripts. Every entry names its file and line. A rewrite settles them one by one, so that nothing of the game gets lost.
 *
 * What only ties the parts of the old program together, such as being added to the stage or a loaded file, no player
 * notices. It is kept apart as `inner`, and a rewrite answers for none of it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { isWithin } from '../classic-project.mjs';
import { findFilters } from '../shaders/find.mjs';
import { resourceReader } from '../shaders/project.mjs';

const flat = (text, most = 240) => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > most ? line.slice(0, most - 1) + '…' : line;
};
const byName = table =>
  new Map(Object.entries(table).flatMap(([kind, names]) => names.split(' ').map(name => [name, kind])));
const kindIn = (table, name) => name && table.find(([pattern]) => pattern.test(name))?.[1];
const add = (map, key, value) => (map.has(key) ? map.get(key).push(value) : map.set(key, [value]));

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
/** Events of the page, by the start of their names. */
const PAGE_EVENTS = [
  [/^key/, 'key'],
  [/^(?:resize|orientationchange|fullscreenchange)/, 'screen'],
  [/visibilitychange$|^(?:blur|focus|pagehide|pageshow|beforeunload)$/, 'background'],
  [/^(?:mouse|wheel|DOMMouseScroll|pointer|contextmenu|dblclick)/, 'mouse'],
  [/^(?:touch|click)/, 'touch'],
  [/^(?:input|paste|copy|cut|composition|change)/, 'input'],
  [/^device/, 'sensor']
];
const INNER_PAGE_EVENT = /^(?:load|error|DOMContentLoaded|unhandledrejection|readystatechange)$/;
/** What a `new` of an engine class says about the game. */
const MADE = [
  [/^egret\.(?:Glow|DropShadow|Blur|ColorMatrix)Filter$/, 'filter'],
  [/^egret\.CustomFilter$/, 'shader'],
  [/^egret\.(?:HttpRequest|WebSocket|URLLoader|ImageLoader)$|^(?:XMLHttpRequest|WebSocket)$/, 'request'],
  [/^egret\.Timer$/, 'timer'],
  [/^egret\.RenderTexture$/, 'capture'],
  [/^egret\.Video$/, 'video'],
  [/^(?:egret\.Sound|Audio|AudioContext)$/, 'sound'],
  [/^egret\.(?:MovieClip|MovieClipDataFactory)$/, 'frames'],
  [/^egret\.(?:Geolocation|DeviceOrientation|Motion)$/, 'sensor'],
  [/^eui\.(?:TextInput|EditableText)$/, 'input'],
  [/^particle\.\w*System$/, 'particles'],
  [/^tiled\.TMXTilemap$/, 'map'],
  [/^(?:Image|Worker|FileReader)$/, 'page']
];
/** What a call of an engine function says about the game. */
const CALLED = [
  [/^egret\.tween\.TweenGroup\.play$/, 'motion'],
  [/^egret\.Graphics\.(?:begin|draw|line|curve|cubic|moveTo|arc)/, 'drawing'],
  [/^egret\.RenderTexture\.drawToTexture$/, 'capture'],
  [/^egret\.(?:Sound\.(?:play|load)|SoundChannel\.stop)$/, 'sound'],
  [/^egret\.Video\.(?:play|load)$/, 'video'],
  [/^egret\.MovieClip\.(?:play|gotoAndPlay|gotoAndStop)$/, 'frames'],
  [/^dragonBones\.\w+\.(?:play\w*|fadeIn\w*|gotoAnd\w+)$/, 'bones'],
  [/^particle\.\w+\.start$/, 'particles'],
  [/^tiled\.TMXUtils\.create$/, 'map'],
  [/^egret\.localStorage\.|^Storage\./, 'save'],
  [/^(?:egret\.)?set(?:Timeout|Interval)$/, 'timer'],
  [/^egret\.startTick$|^requestAnimationFrame$/, 'frame'],
  [/^(?:egret\.)?ExternalInterface\./, 'sdk'],
  [
    /^fetch$|^RES\.getResByUrl$|^egret\.(?:HttpRequest|URLLoader|ImageLoader|WebSocket)\.(?:open|load|connect\w*)$/,
    'request'
  ],
  [/^XMLHttpRequest\.open$/, 'request'],
  [/^egret\.(?:web\.)?getOption$/, 'option'],
  [/^egret\.registerFontMapping$/, 'font'],
  [/^egret\.Stage\.setContentSize$/, 'screen'],
  [/^Navigator\.vibrate$/, 'vibrate'],
  [/^(?:Document|Window|Location|History|Element|HTML\w+|Node|Navigator)\.|^(?:open|alert|confirm|prompt)$/, 'page']
];
const INNER_CALLED = [
  [/\.callLater$/, 'later'],
  [/^RES\.(?:loadConfig|loadGroup|createGroup|loadTheme|getResAsync|destroyRes|registerAnalyzer)$/, 'loading'],
  [/^dragonBones\.\w+\.(?:parse|build|add)\w+$/, 'loading'],
  [/^egret\.(?:getDefinitionByName|getQualified\w+|is|hasDefinition)$|^eval$/, 'reflection']
];
/** What is read from the engine or the browser and changes how the game behaves. */
const READ = [
  [/^(?:egret\.Capabilities|Navigator)\.languages?$/, 'language'],
  [/^egret\.Capabilities\.|^Navigator\.(?:userAgent|platform|vendor)$/, 'platform'],
  [/^Location\.(?:search|hash|href)$/, 'option']
];
const READ_NAMES =
  /^(?:languages?|os|isMobile|runtimeType|engineVersion|supportVersion|renderMode|userAgent|platform|vendor|search|hash|href)$/;
/** What is set and says something about the game: by the name of the property, or by its name in the engine. */
const SET = byName({
  mask: 'mask scrollRect',
  blend: 'blendMode',
  capture: 'cacheAsBitmap',
  screen: 'orientation scaleMode',
  filter: 'filters',
  input: 'maxChars restrict inputType displayAsPassword',
  rule: 'labelFunction'
});
const SET_IN = [
  [/^egret\.SoundChannel\.volume$/, 'sound'],
  [/^egret\.Stage\.(?:frameRate|maxTouches)$/, 'screen'],
  [/^egret\.lifecycle\.on(?:Pause|Resume)$/, 'background'],
  [/^dragonBones\.(?:Slot|Animation|Armature)\.\w+$/, 'bones'],
  [/^Document\.title$|^(?:Window\.location|location)$|^Location\./, 'page']
];
/** Things that one function does several times over, and that are one thing to do. */
const ONCE = new Set(['drawing', 'capture', 'frames']);
/** Things whose name or address may come from a caller, which then is the one that saves or asks. */
const PASSED_ON = new Set(['save', 'request', 'vibrate']);
const PAGE_LISTENER = /^(?:(?:Document|Window|HTML\w*Element|Element|EventTarget|Node)\.)?addEventListener$/;
const PAGE_ANSWER = /^(?:Window|Document|GlobalEventHandlers|WindowEventHandlers|HTML\w*Element|Element)\.on(\w+)$/;
const SOUND_FILE = /[._](?:mp3|ogg|wav|m4a)$/i;
/** Bones that the game keeps without saying what they are. */
const BONES_PLAY = /\.animation\.(?:play|fadeIn|gotoAnd\w+)$/;
const DATA_NAME = /_(?:json|txt|xml|csv)$/;
const WORDS_NAME = /(?:^|[_-])(?:lang|language|locale|i18n)(?:[_-]|$)/i;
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
/** Names that TypeScript knows without a declaration. */
const BUILT_IN = new Set(['arguments', 'undefined', 'globalThis']);

/** The kind of a class, from the engine class it goes back to. */
function kindOf(bases, isEntry) {
  if (isEntry) return 'entry';
  const engine = bases.find(name => ENGINE.test(name.split('.')[0])) ?? '';
  if (engine === 'eui.ItemRenderer') return 'row';
  if (/^eui\.(?:Component|Group|Panel|UILayer|Scroller|ViewStack)$/.test(engine)) return 'view';
  if (engine.startsWith('eui.')) return 'control';
  if (/^egret\.(?:DisplayObjectContainer|Sprite|Shape|Bitmap|TextField|DisplayObject|MovieClip)$/.test(engine))
    return 'view';
  return 'code';
}

/** The sources of a project with the names that TypeScript knows in them. */
function openProgram({ ts }, project) {
  const { owner } = project,
    { SyntaxKind } = ts,
    key = file => path.relative(owner, file).split(path.sep).join('/');
  const config = ts.sys.fileExists(path.join(owner, 'tsconfig.json'))
    ? ts.readConfigFile(path.join(owner, 'tsconfig.json'), ts.sys.readFile).config
    : { include: ['src', 'libs'] };
  const parsed = ts.parseJsonConfigFileContent(config ?? {}, ts.sys, owner);
  const declarations = isWanted =>
    project.modules
      .filter(one => one.from && isWanted(ENGINE_MODULES.has(one.module.toLowerCase())))
      .map(one => path.resolve(one.from.replace(/(?:\.web)?(?:\.min)?\.js$/, '.d.ts')))
      .filter(file => ts.sys.fileExists(file));
  const program = ts.createProgram([...new Set([...parsed.fileNames, ...declarations(() => true)])], {
    ...parsed.options,
    ...{ noEmit: true, skipLibCheck: true, allowJs: true, types: [], outDir: undefined, outFile: undefined }
  });
  const checker = program.getTypeChecker(),
    engine = new Set(declarations(isEngine => isEngine));
  const official = file =>
    engine.has(path.resolve(file)) || ENGINE_MODULES.has(/\/libs\/modules\/([^/]+)\//.exec(file)?.[1].toLowerCase());
  const isOwn = source =>
    !source.isDeclarationFile &&
    isWithin(owner, source.fileName) &&
    // The project has these folders beside its sources. One of the same name among them holds sources too.
    !/^(?:libs|bin-debug|bin-release|scripts|template)\/|(?:^|\/)node_modules\//.test(key(source.fileName));
  const own = program.getSourceFiles().filter(isOwn),
    ownFiles = new Set(own);

  const textOf = node => node.getText(node.getSourceFile());
  const lineOf = node => {
    const source = node.getSourceFile();
    return source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  };
  /** An expression without its brackets and casts. */
  function bare(node) {
    while (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isTypeAssertionExpression(node) ||
      ts.isNonNullExpression(node)
    )
      node = node.expression;
    return node;
  }
  function symbolOf(node) {
    const name = ts.isPropertyAccessExpression(node) ? node.name : node;
    if (!ts.isIdentifier(name)) return undefined;
    const symbol = ts.isShorthandPropertyAssignment(name.parent)
      ? checker.getShorthandAssignmentValueSymbol(name.parent)
      : checker.getSymbolAtLocation(name);
    return symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
  }
  /** Where a symbol is declared. TypeScript may know one property by several symbols, but by a single place. */
  const placeOf = symbol =>
    symbol?.declarations?.find(one => one.body) ?? symbol?.valueDeclaration ?? symbol?.declarations?.[0];
  const madeOf = node => placeOf(symbolOf(node)),
    fullName = symbol => checker.getFullyQualifiedName(symbol).replace(/^"[^"]*"\./, ''),
    isGames = made => made !== undefined && ownFiles.has(made.getSourceFile());

  /**
   * The name of a function, class or constant of the engine or of the browser, as `egret.Sound.play` or
   * `Document.createElement`. A project without the declarations of its engine names only what it writes out in full.
   */
  function outerName(node) {
    const symbol = symbolOf(node),
      from = placeOf(symbol)?.getSourceFile();
    if (from) return official(from.fileName) || program.isSourceFileDefaultLibrary(from) ? fullName(symbol) : undefined;
    const text = textOf(node)
      .replace(/\s+/g, '')
      .replace(/^window\./, '');
    return ENGINE.test(text.split('.')[0]) && /^[\w.]+$/.test(text) ? text : undefined;
  }

  const isFunction = node =>
    ts.isArrowFunction(node) ||
    ts.isFunctionExpression(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isFunctionDeclaration(node) ||
    ts.isConstructorDeclaration(node) ||
    ts.isGetAccessor(node) ||
    ts.isSetAccessor(node);
  function functionAround(node) {
    let at = node.parent;
    while (at && !isFunction(at)) at = at.parent;
    return at;
  }
  /** What a function is called: by its own name, or by the variable or property that holds it. */
  const nameOf = made => {
    if (ts.isConstructorDeclaration(made)) return 'constructor';
    const { parent } = made,
      name = made.name ?? (parent.initializer === made ? parent.name : parent.right === made && parent.left);
    return name ? textOf(name) : undefined;
  };
  /** The file and the start of what stands in a block, which a browser reaches only when the block runs. */
  const placeIn = block => {
    const source = block.getSourceFile();
    return [key(source.fileName), (block.statements?.[0] ?? block).getStart(source)];
  };
  const bodyOf = made => placeIn(made.body)[1];

  const baseOf = node =>
    node?.heritageClauses?.find(one => one.token === SyntaxKind.ExtendsKeyword)?.types[0].expression;
  /** The names of all classes that a class goes back to, as the game writes them. */
  function basesOf(node, names = []) {
    const base = baseOf(node);
    if (!base || names.length > 40) return names;
    const symbol = symbolOf(base);
    names.push(symbol ? fullName(symbol) : textOf(base).replace(/\s+/g, ''));
    // The declarations of the engine write some classes as an interface and a variable.
    return basesOf(
      symbol?.declarations?.find(one => ts.isClassDeclaration(one) || ts.isInterfaceDeclaration(one)),
      names
    );
  }
  function typeName(node) {
    const type = checker.getTypeAtLocation(node);
    return type.symbol ? fullName(type.symbol) : undefined;
  }

  /** The name that a member of the window has: `wx` for `window.wx` and for `window["wx"]`. */
  function onWindow(node) {
    if (!node.expression || bare(node.expression).text !== 'window') return undefined;
    return ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)
      ? node.argumentExpression.text
      : node.name?.text;
  }
  /**
   * Where the first name of an expression comes from: the engine, the page, the game itself, or somebody else. `end` is
   * where that name ends. `window["wx"].login()` asks for `wx`, as `wx.login()` does, unless the game `hung` a `wx`
   * of its own there.
   */
  function originOf(expression, hung) {
    let root = bare(expression),
      first;
    while (ts.isPropertyAccessExpression(root) || ts.isElementAccessExpression(root) || ts.isCallExpression(root)) {
      first = root;
      root = bare(root.expression);
    }
    if (!ts.isIdentifier(root) || BUILT_IN.has(root.text)) return null;
    const asked = first && onWindow(first),
      name = asked ?? root.text,
      { end } = asked ? first : root;
    if (asked && hung.has(name)) return { name, end, from: 'game' };
    if (asked && ENGINE.test(name)) return { name, end, from: 'engine' };
    const symbol = asked
        ? (checker.getTypeAtLocation(root).getProperty(name) ??
          checker.getSymbolsInScope(root, ts.SymbolFlags.Class).find(one => one.name === name))
        : checker.getSymbolAtLocation(root),
      places = symbol?.declarations ?? [],
      files = places.map(one => one.getSourceFile());
    if (!files.length) return { name, end, from: ENGINE.test(name) ? 'engine' : 'undeclared' };
    if (files.some(one => official(one.fileName))) return { name, end, from: 'engine' };
    if (files.some(one => program.isSourceFileDefaultLibrary(one))) return { name, end, from: 'page' };
    // `interface Window { wx: any }` declares one too.
    const isAmbient = one =>
      ts.isPropertySignature(one) ||
      ts.getCombinedModifierFlags(ts.isVariableDeclaration(one) ? (one.parent?.parent ?? one) : one) &
        ts.ModifierFlags.Ambient;
    return files.every(one => one.isDeclarationFile) || places.some(isAmbient)
      ? { name, end, from: 'other', file: key(files[0].fileName) }
      : { name, end, from: 'game' };
  }

  return {
    ...{ ts, SyntaxKind, checker, own, key, textOf, lineOf, bare, symbolOf, placeOf, madeOf, fullName, isGames },
    ...{ outerName, isFunction, functionAround, nameOf, placeIn, bodyOf, baseOf, basesOf, typeName },
    ...{ onWindow, originOf },
    problems: program
      .getSyntacticDiagnostics()
      .filter(one => ownFiles.has(one.file))
      .map(({ file, start, messageText }) => {
        const { line } = file.getLineAndCharacterOfPosition(start);
        return `${key(file.fileName)}:${line + 1} ${ts.flattenDiagnosticMessageText(messageText, ' ')}`;
      })
  };
}

/** Every place where the game calls, makes, sets and names something of its own, by where that thing is declared. */
function indexProgram(program, isKnown) {
  const { ts, SyntaxKind, own, textOf, bare, madeOf, isGames, outerName, isFunction, baseOf, onWindow } = program;
  const index = {
    ...{ calls: new Map(), makes: new Map(), sets: new Map(), literals: new Map() },
    /** Answered events, and calls whose name or address a caller may have given. */
    ...{ listeners: [], passed: [] },
    /** The variables and properties that keep a timer, a request, a sound and the like, with the `new` that made it. */
    holders: new Map(),
    /** Classes that something else names, names of classes in texts, and names that stand for a known text. */
    ...{ named: new Set(), spelled: new Set(), referred: new Set() },
    /** Every word that asks for something, and the beginnings of words that are put together, as in `this["on" + kind]`. */
    ...{ mentioned: new Set(), begun: new Set() },
    /** Names of things that the game puts on the window by itself, as in `window["shop"] = new Shop()`. */
    hung: new Set()
  };
  const classNames = new Set(),
    constantNames = new Set();
  for (const source of own)
    (function find(node) {
      if (ts.isClassDeclaration(node) && node.name) classNames.add(node.name.text);
      if (node.initializer && ts.isStringLiteralLike(node.initializer) && node.name && isKnown(node.initializer.text))
        constantNames.add(node.name.text);
      ts.forEachChild(node, find);
    })(source);

  /** The variable or property that takes what an expression makes. */
  function holderOf(node) {
    let at = node;
    while (at.parent !== bare(at.parent)) at = at.parent;
    const { parent } = at;
    if (parent.initializer === at && parent.name) return parent;
    return ts.isBinaryExpression(parent) && parent.operatorToken.kind === SyntaxKind.EqualsToken && parent.right === at
      ? madeOf(bare(parent.left))
      : undefined;
  }
  /** The text that a name of the game always stands for, such as `static TAP = "tap_mp3"`. */
  function textBehind(node) {
    const made = madeOf(node);
    return isGames(made) && made.name !== node && made.initializer && ts.isStringLiteralLike(made.initializer)
      ? made.initializer.text
      : undefined;
  }
  const knownBehind = node => (constantNames.has(node.text) ? textBehind(node) : undefined);
  /** A call with the keys behind its names. Players keep what they saved under the keys of the old game. */
  function withKeys(call) {
    const keys = call.arguments
      .map(one => [textOf(one), textBehind(bare(one))])
      .filter(([, text]) => text !== undefined)
      .map(([name, text]) => ` · ${name} is "${text}"`);
    return flat(textOf(call)) + keys.join('');
  }

  /** Whether the name of a sound is put together, as in `name + "_mp3"`. A caller may say then which sound it is. */
  function isSoundSum(node) {
    if (ts.isTemplateExpression(node)) return SOUND_FILE.test(node.templateSpans.at(-1).literal.text);
    const { right, operatorToken } = node;
    return operatorToken?.kind === SyntaxKind.PlusToken && ts.isStringLiteralLike(right) && SOUND_FILE.test(right.text);
  }

  /** Whether a word gives a name to something, where every other word asks for what has the name. */
  function isNaming(node) {
    const { parent } = node;
    if (parent.name !== node || ts.isShorthandPropertyAssignment(parent)) return false;
    // `Shape.prototype.toCenter = function () {}`
    return ts.isPropertyAccessExpression(parent)
      ? parent.parent.left === parent && ts.isBinaryExpression(parent.parent) && isFunction(bare(parent.parent.right))
      : true;
  }

  for (const source of own)
    (function walk(node, inside) {
      if (ts.isClassDeclaration(node)) inside = node;
      if (ts.isCallExpression(node)) {
        const called = bare(node.expression),
          isSuper = called.kind === SyntaxKind.SuperKeyword,
          made = isSuper ? baseOf(inside) && madeOf(baseOf(inside)) : madeOf(called);
        if (isGames(made)) add(isSuper ? index.makes : index.calls, made, node);
        if (/^(?:addEventListener|once)$/.test((called.name ?? called).text) && node.arguments.length >= 2)
          index.listeners.push(node);
        const kind = kindIn(CALLED, outerName(called));
        if (PASSED_ON.has(kind)) index.passed.push({ given: node.arguments, kind });
      } else if (ts.isNewExpression(node)) {
        const made = madeOf(bare(node.expression)),
          holder = kindIn(MADE, outerName(bare(node.expression))) && holderOf(node);
        if (isGames(made)) add(index.makes, made, node);
        if (holder) index.holders.set(holder, node);
      } else if (ts.isBinaryExpression(node) && node.operatorToken.kind === SyntaxKind.EqualsToken) {
        const made = madeOf(bare(node.left)),
          hung = onWindow(bare(node.left)),
          value = bare(node.right);
        if (isGames(made)) add(index.sets, made, node);
        // `window["wx"] = window["wx"] || {}` only stands in for what the page may have.
        const isOwn = value.kind !== SyntaxKind.NullKeyword && value.properties?.length !== 0;
        if (hung && isOwn && !ts.isBinaryExpression(value)) index.hung.add(hung);
      } else if (node.name && ts.isObjectLiteralExpression(node.parent)) add(index.literals, node.name.text, node);
      else if (ts.isStringLiteralLike(node)) {
        const last = node.text.split('.').at(-1);
        if (classNames.has(last)) index.spelled.add(last);
        index.mentioned.add(last);
      } else if (ts.isIdentifier(node)) {
        if (!isNaming(node)) index.mentioned.add(node.text);
        if (classNames.has(node.text) && !ts.isPartOfTypeNode(node)) {
          const made = madeOf(node);
          if (made && ts.isClassDeclaration(made) && made.name !== node && made !== inside) index.named.add(made);
        }
        if (knownBehind(node) !== undefined) index.referred.add(madeOf(node));
      } else if (ts.isElementAccessExpression(node)) {
        let first = bare(node.argumentExpression);
        while (ts.isBinaryExpression(first)) first = bare(first.left);
        const begins = ts.isTemplateExpression(first)
          ? first.head.text
          : ts.isStringLiteralLike(first)
            ? first.text
            : '';
        if (begins) index.begun.add(begins);
      } else if (isSoundSum(node)) index.passed.push({ given: [node], kind: 'sound' });
      ts.forEachChild(node, child => walk(child, inside));
    })(source);
  return { ...index, holderOf, textBehind, knownBehind, withKeys };
}

/**
 * Follows every function that answers an event to the place that hands it over. Many games bind their presses with
 * helpers such as `this.addTap(this.btnBuy, this.onBuy)` or with lists of `{ ui, callback }`, and the button and its
 * answer stand there. The same goes for the keys of a save and the addresses of requests.
 */
function followAnswers(program, index) {
  const { ts, SyntaxKind, checker, textOf, bare, placeOf, madeOf, fullName, isGames, outerName } = program,
    { isFunction, placeIn, basesOf, typeName } = program,
    { calls, makes, sets, literals, holderOf } = index;
  const placed = new Map(),
    answered = new Set(),
    heldBy = new Map();

  /** The function an expression stands for, and the name of the game that somebody else gives a function to. */
  function answersOf(expression) {
    const node = bare(expression);
    if (isFunction(node)) return { made: [node], held: [] };
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'bind'
    )
      return answersOf(node.expression.expression);
    const made = madeOf(node);
    if (!isGames(made)) return { made: [], held: [] };
    if (isFunction(made)) return { made: made.body ? [made] : [], held: [] };
    const start = made.initializer && bare(made.initializer);
    return { made: start && isFunction(start) ? [start] : [], held: [made] };
  }

  /** The names that a function calls and that somebody else gives a function to, such as `this.onClose`. */
  function heldIn(made, isNear = true) {
    if (isNear && heldBy.has(made)) return heldBy.get(made);
    const found = new Set();
    if (isNear) heldBy.set(made, found);
    (function walk(node) {
      if (node !== made.body && isFunction(node)) return;
      if (ts.isCallExpression(node)) {
        let called = bare(node.expression);
        if (ts.isPropertyAccessExpression(called) && /^(?:call|apply)$/.test(called.name.text))
          called = bare(called.expression);
        const from = madeOf(called),
          isGiven = isGames(from) && (ts.isPropertyDeclaration(from) || ts.isPropertySignature(from)),
          // A method of the same object that the answer calls, such as `this.close()`.
          isOwn = isGames(from) && from.body && called.expression?.kind === SyntaxKind.ThisKeyword;
        if (isGiven || (isGames(from) && ts.isParameter(from) && from.parent !== made)) found.add(from);
        else if (isNear && isOwn) for (const one of heldIn(from, false)) found.add(one);
      }
      ts.forEachChild(node, walk);
    })(made.body);
    return found;
  }

  /** Every place that gives a value to a parameter or a property, with what else is given there. */
  function givenTo(made) {
    const found = [];
    if (ts.isParameter(made)) {
      const to = made.parent,
        at = to.parameters.indexOf(made);
      if (ts.isSetAccessor(to))
        for (const node of sets.get(madeOf(to.name)) ?? []) found.push({ node, value: node.right });
      const places = ts.isConstructorDeclaration(to)
        ? makes.get(to.parent)
        : calls.get(to.name ? madeOf(to.name) : holderOf(to));
      for (const node of places ?? [])
        if (node.arguments?.[at]) found.push({ node, value: node.arguments[at], given: node.arguments, to });
      if (!made.modifiers?.length) return found;
    }
    for (const node of sets.get(made) ?? []) found.push({ node, value: node.right });
    for (const node of literals.get(made.name.text) ?? [])
      if (expectedIn(node.parent, made.name.text) === made)
        found.push({ node, value: node.initializer ?? (node.body ? node : node.name), object: node.parent });
    return found;
  }
  /** The declaration of the property that an object in the code is expected to have. */
  const expectedIn = (object, name) => placeOf(checker.getContextualType(object)?.getProperty(name));

  /** What an expression of a function stands for at a place that calls it. Nothing when the place leaves it out. */
  function seenFrom(expression, there) {
    const node = expression && bare(expression);
    if (!node) return undefined;
    if (ts.isBinaryExpression(node) && /^(?:\|\||\?\?)$/.test(node.operatorToken.getText()))
      return seenFrom(node.left, there) ?? seenFrom(node.right, there);
    const made = madeOf(node);
    if (made && there.given && ts.isParameter(made) && made.parent === there.to)
      return there.given[there.to.parameters.indexOf(made)] ?? made.initializer;
    const name = made?.name?.text;
    if (name && there.object && expectedIn(there.object, name) === made) {
      const held = there.object.properties.find(one => one.name?.text === name);
      return held && (held.initializer ?? held.name);
    }
    return node;
  }

  /** The event that an expression names: of the engine, of the page or of the game itself. */
  function eventOf(expression, depth = 0) {
    const node = expression && bare(expression);
    if (!node) return {};
    // The engine writes its event TOUCH_TAP as `touchTap`.
    if (ts.isStringLiteralLike(node))
      return { name: node.text.replace(/([a-z\d])([A-Z])/g, '$1_$2').toUpperCase(), text: node.text };
    if (ts.isConditionalExpression(node)) return eventOf(node.whenTrue, depth);
    if (ts.isBinaryExpression(node)) return eventOf(node.left, depth);
    const outer = outerName(node);
    if (outer) return { name: outer.split('.').at(-1), of: outer };
    const start = madeOf(node)?.initializer,
      behind = start && depth < 4 ? eventOf(start, depth + 1) : {};
    // A text of the game's own that is spelled like an event of the engine stays the game's own.
    return behind.of ? behind : { name: flat(textOf(node), 60), games: true };
  }

  /** What an answered event means to a player: a kind, and whether it only ties parts of the program together. */
  function meaningOf(event, target, isPage) {
    if (isPage)
      return { kind: kindIn(PAGE_EVENTS, event.text) ?? 'page', inner: INNER_PAGE_EVENT.test(event.text ?? '') };
    if (!event.name || event.games) return { kind: 'message', inner: true };
    const type = target && typeName(target),
      kind = EVENTS.get(event.name);
    if (kind === 'change' && type === 'eui.Scroller') return { kind: 'scroll' };
    // A model of the game that tells of a change is no control that the player moves.
    if (kind === 'change' && type && !isControl(target)) return { kind: 'message', inner: true };
    if (kind) return { kind };
    if (event.name === 'RESIZE' && target && (type === 'egret.Stage' || /\bstage$/i.test(textOf(target))))
      return { kind: 'screen' };
    if (event.name === 'COMPLETE' && /^dragonBones\.|\.(?:Tween\w+|MovieClip)$/.test(`${type} ${event.of}`))
      return { kind: 'end', inner: true };
    if (INNER_EVENTS.has(event.name)) return { kind: INNER_EVENTS.get(event.name), inner: true };
    return event.of ? { kind: 'event' } : { kind: 'message', inner: true };
  }
  function isControl(node) {
    const { symbol } = checker.getTypeAtLocation(node),
      names = [fullName(symbol), ...basesOf(symbol.declarations?.find(one => one.heritageClauses))];
    return (
      !names.some(name => ENGINE.test(name.split('.')[0])) ||
      names.some(name => /^(?:eui\.|egret\.(?!EventDispatcher|HashObject))/.test(name))
    );
  }

  /**
   * Where a function turns to one of the buttons that share it, as by `case this.btnBuy:` or `if (e.target == this.btnBuy)`.
   * That the function ran does not say which of them was pressed.
   */
  function turnTo(target, made) {
    const wanted = target && madeOf(bare(target));
    if (!wanted) return undefined;
    const isIt = node => madeOf(bare(node)) === wanted;
    const asks = expression => {
      const { left, right, operatorToken } = bare(expression);
      if (!operatorToken) return false;
      return /^===?$/.test(operatorToken.getText()) ? isIt(left) || isIt(right) : asks(left) || asks(right);
    };
    let found;
    (function walk(node) {
      if (found) return;
      if (ts.isCaseClause(node) && isIt(node.expression)) {
        const { clauses } = node.parent;
        found = clauses.slice(clauses.indexOf(node)).find(one => one.statements.length);
      } else if (ts.isIfStatement(node) && asks(node.expression)) found = node.thenStatement;
      ts.forEachChild(node, walk);
    })(made.body);
    return found;
  }

  const place = (node, one) => {
    if (!placed.get(node)?.some(other => other.on === one.on && other.told === one.told)) add(placed, node, one);
  };
  function follow({ event, target, value, node, isPage, about }, seen = []) {
    if (/^(?:null|undefined)$/.test(textOf(value))) return;
    const { made, held } = answersOf(value);
    let given = 0;
    if (seen.length < 6)
      for (const name of new Set([...held, ...made.flatMap(one => [...heldIn(one)])])) {
        if (seen.includes(name)) continue;
        for (const there of givenTo(name)) {
          given++;
          const on = seenFrom(target, there);
          // The button may lie inside of the class that takes the function. What takes it says more here.
          const taker = on === target ? (there.node.left ?? there.node.name ?? there.node.expression) : undefined;
          follow(
            {
              ...{ event: seenFrom(event, there), target: on, value: there.value, node: there.node, isPage },
              about: taker && textOf(taker)
            },
            [...seen, name]
          );
        }
      }
    // A helper hands the function on, and its callers have been noted.
    if (!made.length && given) return;
    const told = eventOf(event),
      meaning = meaningOf(told, target, isPage);
    if (!meaning.inner) for (const one of made) answered.add(one);
    place(node, {
      ...{ ...meaning, target, on: flat(about ?? (target ? textOf(target) : 'this'), 80) },
      told: `${(isPage && told.text) || (told.name ?? '?')} → ${flat(textOf(bare(value)), 200)}`,
      answer: made.length ? placeIn(turnTo(target, made[0]) ?? made[0].body) : null
    });
  }
  for (const node of index.listeners) {
    const called = bare(node.expression),
      isPage = PAGE_LISTENER.test(outerName(called) ?? ''),
      target = ts.isPropertyAccessExpression(called) ? bare(called.expression) : undefined;
    follow({ event: node.arguments[0], target, value: node.arguments[1], node, isPage });
  }

  /** Notes the callers that give the key of a save, the address of a request, a sound or the length of a shake. */
  function passOn(given, kind, seen) {
    const from = new Set();
    for (const one of given)
      (function walk(node) {
        const made = ts.isIdentifier(node) ? madeOf(node) : undefined;
        if (isGames(made) && ts.isParameter(made) && !(made.type && ts.isFunctionTypeNode(made.type))) from.add(made);
        if (!isFunction(node)) ts.forEachChild(node, walk);
      })(one);
    for (const made of from) {
      if (seen.has(made) || seen.size > 24) continue;
      seen.add(made);
      for (const { node, value, given: all } of givenTo(made)) {
        // A game gives an empty name where it wants no sound.
        if (!all || (kind === 'sound' && bare(value).text === '')) continue;
        place(node, { kind, told: kind === 'save' ? index.withKeys(node) : flat(textOf(node)) });
        passOn([value], kind, seen);
      }
    }
  }
  for (const { given, kind } of index.passed) passOn(given, kind, new Set());
  return { placed, answered, answersOf, meaningOf };
}

/** Tells the functions that hold rules of the game from the ones that only move things around. */
function createRuleReader({ ts, SyntaxKind, checker, textOf, bare }) {
  const { NumberLike, StringLike, BooleanLike } = ts.TypeFlags;
  const isTyped = (node, flags) => {
    const type = checker.getNonNullableType(checker.getTypeAtLocation(node));
    return (type.isUnion() ? type.types : [type]).every(one => one.flags & flags);
  };
  const isNothing = node =>
    node.kind === SyntaxKind.NullKeyword || (ts.isIdentifier(node) && node.text === 'undefined');
  const isKept = node => ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node);
  /** Whether a condition asks about the game, and not only whether an object is there. */
  function weighs(expression) {
    const node = bare(expression);
    if (ts.isPrefixUnaryExpression(node)) return weighs(node.operand);
    if (ts.isBinaryExpression(node))
      return /^(?:&&|\|\|)$/.test(node.operatorToken.getText())
        ? weighs(node.left) || weighs(node.right)
        : !isNothing(bare(node.left)) && !isNothing(bare(node.right));
    if (ts.isIdentifier(node) || isKept(node)) return isTyped(node, NumberLike | StringLike | BooleanLike);
    return node.kind !== SyntaxKind.ThisKeyword;
  }
  const askedBy = node => {
    if (ts.isIfStatement(node) || ts.isWhileStatement(node) || ts.isDoStatement(node)) return node.expression;
    return ts.isConditionalExpression(node) ? node.condition : undefined;
  };
  /** Whether a function decides, computes, draws lots or reads the clock. */
  return made => {
    const found = {};
    (function walk(node) {
      const asked = askedBy(node);
      if (asked) found.decides ||= weighs(asked);
      else if (ts.isSwitchStatement(node)) found.decides = true;
      else if (ts.isBinaryExpression(node)) {
        const sign = node.operatorToken.getText();
        if (/^[-*/%]$/.test(sign) || (sign === '+' && isTyped(node, NumberLike))) found.computes = true;
        else if (/^[-+*/%]=$/.test(sign)) found.computes ||= isKept(node.left) && isTyped(node.left, NumberLike);
        else if (/^[<>]=?$|^[=!]==?$/.test(sign)) found.decides ||= ts.isReturnStatement(node.parent);
      } else if (ts.isPostfixUnaryExpression(node) || ts.isPrefixUnaryExpression(node))
        found.computes ||= /^(?:\+\+|--)/.test(ts.tokenToString(node.operator)) && isKept(bare(node.operand));
      else if (ts.isCallExpression(node)) {
        found.chance ||= textOf(node.expression) === 'Math.random';
        found.clock ||= textOf(node.expression) === 'Date.now';
      } else if (ts.isNewExpression(node))
        found.clock ||= textOf(node.expression) === 'Date' && !node.arguments?.length;
      ts.forEachChild(node, walk);
    })(made.body);
    return found;
  };
}

/** The first line that the author wrote above a function. */
function commentOf(ts, node) {
  const { text } = node.getSourceFile(),
    last = ts.getLeadingCommentRanges(text, node.getFullStart())?.at(-1);
  if (!last) return '';
  const lines = text
    .slice(last.pos, last.end)
    .replace(/^\/\*+|\*+\/$|^\/\/+/g, '')
    .split('\n')
    .map(line => line.replace(/^[\s*/]+/, '').trim());
  return flat(lines.find(line => /[\p{L}\d]/u.test(line) && !line.startsWith('@')) ?? '', 100);
}

/** Whether an expression is a number, a sum of numbers or a short list of them. */
function isNumeric(ts, node) {
  if (ts.isNumericLiteral(node)) return true;
  if (ts.isPrefixUnaryExpression(node)) return isNumeric(ts, node.operand);
  if (ts.isParenthesizedExpression(node)) return isNumeric(ts, node.expression);
  if (ts.isBinaryExpression(node))
    return /^[-+*/%]$/.test(node.operatorToken.getText()) && isNumeric(ts, node.left) && isNumeric(ts, node.right);
  const isShortList = ts.isArrayLiteralExpression(node) && node.elements.length > 0 && node.elements.length < 8;
  return isShortList && node.elements.every(one => isNumeric(ts, one));
}

/** Whether a function only hands a value on, as most constructors and accessors do. */
function isPlain(ts, made) {
  const { statements } = made.body;
  if (!statements || !(ts.isConstructorDeclaration(made) || ts.isGetAccessor(made) || ts.isSetAccessor(made)))
    return false;
  return statements.every(one => {
    if (ts.isReturnStatement(one)) return true;
    const does = ts.isExpressionStatement(one) ? one.expression : undefined;
    return (
      (does && ts.isCallExpression(does) && does.expression.kind === ts.SyntaxKind.SuperKeyword) ||
      (does && ts.isBinaryExpression(does) && does.operatorToken.kind === ts.SyntaxKind.EqualsToken)
    );
  });
}

/** What a literal in the code holds. */
function countIn(ts, node) {
  const found = { texts: 0, numbers: 0, entries: 0 };
  (function walk(at) {
    if (ts.isNumericLiteral(at)) found.numbers++;
    else if (ts.isStringLiteralLike(at)) found.texts++;
    else if (at !== node && (ts.isObjectLiteralExpression(at) || ts.isArrayLiteralExpression(at))) found.entries++;
    ts.forEachChild(at, walk);
  })(node);
  return found;
}

/** The words that the game keeps in files for each language, by the names its sources ask for them with. */
function readWords(owner, resources) {
  const words = new Map();
  for (const one of resources.values()) {
    if (!WORDS_NAME.test(one.name) || one.holds !== 'data') continue;
    const table = JSON.parse(fs.readFileSync(path.join(owner, one.file), 'utf8').replace(/^\uFEFF/, ''));
    for (const [name, text] of Object.entries(table ?? {})) if (typeof text === 'string') add(words, name, text);
  }
  return words;
}

export function readSources({ compiler, project, entry, resources = new Map(), parts = new Map(), skins = [] }) {
  const program = openProgram(compiler, project),
    { ts, SyntaxKind, checker, own, key, textOf, lineOf, bare, placeOf, madeOf, fullName, isGames } = program,
    { outerName, isFunction, functionAround, nameOf, placeIn, bodyOf, basesOf, originOf } = program;
  const skinNames = new Set(
      skins.flatMap(one => [one.class, one.class && `skins.${one.class}`, one.file]).filter(Boolean)
    ),
    inSkins = new Set(JSON.stringify(skins).match(/[\w$]+/g) ?? []),
    allNames = [...resources.keys(), ...parts.keys()],
    dictionary = readWords(project.owner, resources),
    // The ending alone names no sound.
    isSound = name => resources.get(name)?.type === 'sound' || name.search(SOUND_FILE) > 0,
    skinIn = text => [text.replace(/^\.\//, '')].find(name => skinNames.has(name)),
    isKnown = text => resources.has(text) || parts.has(text) || isSound(text) || skinIn(text) !== undefined;
  const index = indexProgram(program, isKnown),
    { placed, answered, answersOf, meaningOf } = followAnswers(program, index),
    rulesOf = createRuleReader(program);
  /** Whether nothing in the game names a function, and nothing outside of it expects one of that name. */
  function isForgotten(at, method) {
    const name = method.split('.').at(-1);
    if (ts.isConstructorDeclaration(at) || ts.isAccessor(at) || index.mentioned.has(name) || inSkins.has(name))
      return false;
    if ([...index.begun].some(one => name.startsWith(one))) return false;
    return !(ts.isClassLike(at.parent) ? (at.parent.heritageClauses ?? []) : [])
      .flatMap(one => [...one.types])
      .map(one => checker.getTypeAtLocation(one))
      .some(type => type.flags & ts.TypeFlags.Any || type.getProperty(name));
  }
  const units = [],
    outside = new Map(),
    uses = new Map(),
    /** What is told to a kept timer, request or sound, which belongs to the line that makes it. */
    told = [],
    thingOf = new Map();

  /** The names that a name put together from pieces may stand for, such as `icon_${id}_png` or `"icon_" + id`. */
  function fitting(node) {
    const pieces = [];
    (function collect(at) {
      if (ts.isStringLiteralLike(at)) pieces.push(at.text);
      else if (ts.isTemplateExpression(at)) pieces.push(at.head.text, ...at.templateSpans.map(one => one.literal.text));
      else if (ts.isBinaryExpression(at) && at.operatorToken.kind === SyntaxKind.PlusToken) {
        collect(at.left);
        collect(at.right);
      } else pieces.push('');
    })(bare(node));
    const written = pieces.join('').length;
    if (written < 3 || pieces.length < 2) return [];
    return allNames.filter(name => {
      if (name.length <= written || !name.startsWith(pieces[0]) || !name.endsWith(pieces.at(-1))) return false;
      let at = 0;
      for (const piece of pieces) {
        const found = name.indexOf(piece, at);
        if (found < 0) return false;
        at = found + piece.length;
      }
      return true;
    });
  }

  for (const source of own) {
    const file = key(source.fileName),
      classes = [];
    (function find(node) {
      if (ts.isClassDeclaration(node) && node.name) classes.push(node);
      else ts.forEachChild(node, find);
    })(source);
    for (const node of [...classes, source]) {
      const isLoose = node === source,
        name = isLoose ? undefined : fullName(checker.getSymbolAtLocation(node.name)),
        bases = isLoose ? [] : basesOf(node),
        isAdapter = node.heritageClauses?.some(one => /\beui\.I(?:Asset|Theme)Adapter\b/.test(textOf(one))),
        kind = isAdapter ? 'adapter' : isLoose ? 'code' : kindOf(bases, name === entry),
        does = [],
        inner = [],
        words = new Set(),
        worn = new Set(),
        seen = new Set(),
        once = new Map(),
        methods = [],
        tables = new Set(),
        numbers = [];
      const here = at => `${file}:${lineOf(at)}`;
      /**
       * `probe` is a place of this file that runs with the thing. `answer` is where the answer to an event stands, or null
       * when nobody finds it: that a button waits for its answer does not say that it was pressed.
       */
      const note = (one, at, what, method, { probe, answer, list = does } = {}) => {
        const line = lineOf(at),
          before = ONCE.has(one) && once.get(`${one} ${method}`);
        if (before) {
          if (one !== 'drawing' && !before.what.includes(what)) before.what = flat(`${before.what} · ${what}`, 400);
          return before;
        }
        if (seen.has(`${one} ${line} ${what}`)) return undefined;
        seen.add(`${one} ${line} ${what}`);
        const thing = { kind: one, line, what, ...(method && { method }), probe: probe ?? at.getStart(source), answer };
        // The adapters of a project only bring the engine and its files together. The new engine needs none.
        (isAdapter ? inner : list).push(thing);
        if (ONCE.has(one)) once.set(`${one} ${method}`, thing);
        return thing;
      };
      const foreign = (origin, at, member) => {
        const one = outside.get(origin.name) ?? { name: origin.name, from: origin.file ?? origin.from, uses: {} };
        if (!Object.hasOwn(one.uses, member)) one.uses[member] = [];
        one.uses[member].push(here(at));
        outside.set(origin.name, one);
      };
      /** A known name in the code: of a resource or of a skin. */
      const known = (text, at, method) => {
        if (isSound(text)) note('sound', at, text, method);
        if (resources.has(text) || parts.has(text)) add(uses, text, here(at));
        else if (skinIn(text) !== undefined) worn.add(skinIn(text));
      };
      const together = (at, method) => {
        const names = fitting(at),
          sounds = names.filter(isSound);
        for (const one of names) add(uses, one, `${here(at)} (put together)`);
        if (sounds.length) note('sound', at, flat(`${textOf(at)}: ${sounds.join(', ')}`), method);
      };
      const text = (at, method) => {
        const { parent } = at,
          value = ts.isTemplateExpression(at) ? textOf(at).slice(1, -1) : at.text;
        if (ts.isTemplateExpression(at)) together(at, method);
        // Of a text that a name stands for, the places that use the name count.
        else if (parent.initializer !== at || !index.referred.has(parent)) known(value, at, method);
        const isSum = one => ts.isBinaryExpression(one) && one.operatorToken.kind === SyntaxKind.PlusToken;
        if (isSum(parent)) {
          let whole = parent;
          while (isSum(whole.parent)) whole = whole.parent;
          together(whole, method);
        }
        // Words that a player may read hold a letter outside of ASCII, or stand where a text belongs.
        const isShown =
          ts.isBinaryExpression(parent) &&
          ts.isPropertyAccessExpression(parent.left) &&
          /^(?:text|label|prompt)$/.test(parent.left.name.text);
        if (/[^\x00-\xff]/.test(value) || (isShown && value.trim())) words.add(flat(value, 120));
        else if (ts.isCallExpression(parent) && dictionary.has(value))
          words.add(
            `${value}: ${dictionary
              .get(value)
              .slice(0, 2)
              .map(one => flat(one, 80))
              .join(' / ')}`
          );
      };
      const answerOf = value => {
        const [answer] = answersOf(value).made;
        return answer ? placeIn(answer.body) : null;
      };
      const set = (at, method) => {
        const value = bare(at.right),
          what = flat(textOf(at)),
          to = at.left.name.text,
          outer = outerName(at.left),
          one = SET.get(to),
          other = kindIn(SET_IN, outer);
        const isEmpty =
          [SyntaxKind.NullKeyword, SyntaxKind.FalseKeyword].includes(value.kind) ||
          (ts.isIdentifier(value) && value.text === 'undefined') ||
          (ts.isArrayLiteralExpression(value) && !value.elements.length);
        if (to === 'skinName' && ts.isStringLiteralLike(value)) worn.add(skinIn(value.text) ?? value.text);
        // A filter that is made on the spot has a line of its own.
        else if (one && !isEmpty && !(one === 'filter' && /\bnew\s/.test(what)))
          note(one, at, what, method, { answer: one === 'rule' ? answerOf(at.right) : undefined });
        else if (outer === 'egret.TextField.type' && /input/i.test(textOf(at.right))) note('input', at, what, method);
        else if (other)
          note(other, at, what, method, { answer: other === 'background' ? answerOf(at.right) : undefined });
        else if (PAGE_ANSWER.test(outer ?? '')) {
          const meaning = meaningOf({ text: PAGE_ANSWER.exec(outer)[1] }, undefined, true);
          note(meaning.kind, at, what, method, { answer: answerOf(at.right), list: meaning.inner ? inner : does });
        }
      };
      /** Data that the game reads from a file: its tables, and its words in every language. */
      const table = (at, method) => {
        const asked = at.arguments[0] && bare(at.arguments[0]);
        if (!asked) return;
        const value = ts.isStringLiteralLike(asked) ? asked.text : index.textBehind(asked);
        const data = (value === undefined ? fitting(asked) : [value]).filter(one => {
          const { holds, type } = resources.get(one) ?? {};
          return resources.has(one) ? /^(?:data|text)$/.test(holds ?? type) : DATA_NAME.test(one);
        });
        if (!data.length) return;
        const isWords = data.some(one => WORDS_NAME.test(one));
        note(isWords ? 'language' : 'table', at, `reads ${flat(data.join(', '), 200)}`, method);
      };
      /** Every field of what goes into the save, from the type of the object that becomes its text. */
      const fields = (at, method) =>
        (function find(inside) {
          if (ts.isCallExpression(inside) && inside.arguments[0] && textOf(inside.expression) === 'JSON.stringify')
            for (const one of checker.getPropertiesOfType(checker.getTypeAtLocation(inside.arguments[0]))) {
              const from = placeOf(one);
              if (!isGames(from) || isFunction(from) || !from.name) continue;
              const type = checker.typeToString(checker.getTypeOfSymbolAtLocation(one, inside)),
                place = `${key(from.getSourceFile().fileName)}:${lineOf(from)}`;
              note('save', inside, flat(`field ${one.name}: ${type} (${place})`), method);
            }
          ts.forEachChild(inside, find);
        })(functionAround(at)?.body ?? at);
      const call = (at, method) => {
        const called = bare(at.expression),
          held = ts.isPropertyAccessExpression(called) && index.holders.get(madeOf(bare(called.expression))),
          // Without the declarations of the engine, only the `new` tells what a kept request or sound is.
          outer = outerName(called) ?? (held ? `${outerName(bare(held.expression))}.${called.name.text}` : undefined),
          one = kindIn(CALLED, outer) ?? (!outer && BONES_PLAY.test(textOf(called)) ? 'bones' : undefined);
        if (outer === 'egret.Tween.get') {
          // The whole chain of steps belongs to one motion.
          let whole = at;
          while (ts.isPropertyAccessExpression(whole.parent) && ts.isCallExpression(whole.parent.parent))
            whole = whole.parent.parent;
          note('motion', at, flat(textOf(whole), 600), method);
        } else if (one && held && kindIn(MADE, outerName(bare(held.expression))) === one)
          told.push({ held, what: `${called.name.text}(${flat(at.arguments.map(textOf).join(', '), 160)})` });
        else if (one && !PAGE_LISTENER.test(outer)) {
          const whole = one === 'save' ? index.withKeys(at) : flat(textOf(at));
          note(one, at, one === 'drawing' ? 'draws with graphics' : whole, method);
        } else if (kindIn(INNER_CALLED, outer))
          note(kindIn(INNER_CALLED, outer), at, flat(textOf(at)), method, { list: inner });
        if (/^RES\.getRes/.test(outer ?? '')) table(at, method);
        if (one === 'save' && /setItem$/.test(outer)) fields(at, method);
        const origin = originOf(at.expression, index.hung);
        if (origin && (origin.from === 'other' || origin.from === 'undeclared')) {
          // `login` of `wx.login`, `window["wx"]["login"]` and `(window as any).wx.login`.
          const member = source.text
            .slice(origin.end, at.expression.end)
            .replace(/\s+/g, '')
            .replace(/\[["'](\w+)["']\]/g, '.$1')
            .replace(/^[^.]*\./, '');
          foreign(origin, at, member || '()');
          note('sdk', at, flat(textOf(at)), method);
        }
      };
      const answer = (at, one, method) => {
        const held = one.target && index.holders.get(madeOf(one.target));
        if (held && /^(?:timer|loading|sound)$/.test(one.kind)) told.push({ held, what: one.told, answer: one.answer });
        else
          note(one.kind, at, one.on ? `${one.on} ${one.told}` : one.told, method, {
            ...{ answer: one.answer, list: one.inner ? inner : does }
          });
      };
      const rule = (at, method) => {
        const { decides, computes, chance, clock } = rulesOf(at);
        if (isAdapter || answered.has(at) || !(decides || chance || clock || (computes && kind === 'code'))) return;
        const isNamed = at.name || ts.isConstructorDeclaration(at),
          given = at.parameters.map(one => textOf(one.name)).join(', '),
          about = [commentOf(ts, isNamed ? at : at.parent), chance && 'draws lots', clock && 'reads the clock'];
        note(
          'rule',
          at.name ?? at,
          [`${method ?? 'a function'}(${given})`, ...about.filter(Boolean)].join(' · '),
          method,
          {
            probe: bodyOf(at)
          }
        );
      };
      /** Lists and numbers that the author wrote into the code. */
      const content = (at, method) => {
        const isHeld = ts.isPropertyDeclaration(at) || ts.isVariableDeclaration(at),
          value = isHeld ? at.initializer && bare(at.initializer) : at;
        if (!value) return;
        const isList = ts.isArrayLiteralExpression(value);
        if (isHeld && !functionAround(at) && isNumeric(ts, value)) {
          // These two only say that nothing has begun yet.
          if (!/^(?:0|-1)$/.test(textOf(value))) numbers.push(at);
        } else if (isList || ts.isObjectLiteralExpression(value)) {
          let around = value.parent;
          while (around && !tables.has(around) && !isFunction(around)) around = around.parent;
          if (tables.has(value) || tables.has(around)) return;
          const { texts, numbers: counted, entries } = countIn(ts, value);
          if (texts + counted < 4 || !(entries > 1 || (isHeld && (counted || isList)))) return;
          tables.add(value);
          note('table', at, flat(`${isHeld ? textOf(at.name) + ' = ' : ''}${textOf(value)}`), method);
        }
      };

      const visit = (at, method) => {
        if (isLoose && ts.isClassDeclaration(at) && at.name) return;
        if (isFunction(at) && at.body && !functionAround(at)) {
          method = nameOf(at) ?? method;
          if (method && at.body.statements?.length !== 0)
            methods.push({
              name: method,
              line: lineOf(at),
              probe: bodyOf(at),
              isSaid: answered.has(at) || isPlain(ts, at),
              isIdle: isForgotten(at, method)
            });
          rule(at, method);
        }
        for (const one of placed.get(at) ?? []) answer(at, one, method);
        if (ts.isCallExpression(at)) call(at, method);
        else if (ts.isNewExpression(at)) {
          const one = kindIn(MADE, outerName(bare(at.expression))),
            thing = one && note(one, at, flat(textOf(at)), method);
          if (thing) thingOf.set(at, thing);
        } else if (ts.isBinaryExpression(at)) {
          if (at.operatorToken.kind === SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(at.left))
            set(at, method);
        } else if (ts.isPropertyAccessExpression(at)) {
          const isWritten = ts.isBinaryExpression(at.parent) && at.parent.left === at,
            outer = !isWritten && READ_NAMES.test(at.name.text) ? outerName(at) : undefined,
            isWindow = !isWritten && textOf(at.expression) === 'window';
          if (kindIn(READ, outer)) note(kindIn(READ, outer), at, outer, method);
          if (isWindow && !checker.getTypeAtLocation(at.expression).getProperty(at.name.text))
            foreign({ name: 'window.' + at.name.text, from: 'undeclared' }, at, at.name.text);
        } else if (ts.isIdentifier(at)) {
          const behind = index.knownBehind(at);
          if (behind !== undefined) known(behind, at, method);
        } else if (ts.isStringLiteralLike(at) || ts.isTemplateExpression(at)) text(at, method);
        else if (
          ts.isPropertyDeclaration(at) ||
          ts.isVariableDeclaration(at) ||
          ts.isArrayLiteralExpression(at) ||
          ts.isObjectLiteralExpression(at)
        )
          content(at, method);
        ts.forEachChild(at, child => visit(child, method));
      };
      if (bases.includes('eui.Panel'))
        note('touch', node.name, 'eui.Panel: the player drags it by its moveArea and closes it with its closeButton');
      ts.forEachChild(node, child => visit(child, undefined));
      if (numbers.length) {
        const listed = numbers.map(one => `${textOf(one.name)} = ${textOf(one.initializer)}`).join(', ');
        note('numbers', numbers[0], flat(listed, 600), undefined, { probe: numbers[0].initializer.getStart(source) });
      }
      if (isLoose && !does.length && !inner.length && !words.size && !methods.length) continue;
      const forgotten = new Set(methods.filter(one => one.isIdle).map(one => one.name));
      for (const one of does) if (forgotten.has(one.method)) one.unused = true;
      const noted = new Set([...does, ...inner].map(one => one.method)),
        isNamed = one => isLoose || name === entry || index.named.has(one) || index.spelled.has(one.name.text),
        line = isLoose ? 1 : lineOf(node);
      units.push({
        id: classes.length > 1 || (isLoose && classes.length) ? `${file}#${name ?? 'functions'}` : file,
        ...{ kind, class: name, file, line, lines: source.getLineAndCharacterOfPosition(node.end).line + 2 - line },
        ...{
          extends: bases,
          skins: [...worn],
          ...(!isNamed(node) && !inSkins.has(node.name.text) && { unused: true })
        },
        ...{ does, inner, words: [...words] },
        // Functions that no entry speaks of.
        rest: methods.filter(one => !one.isSaid && !noted.has(one.name)).map(one => `${one.name}:${one.line}`),
        methods: methods.map(({ isSaid, isIdle, ...one }) => one)
      });
    }
  }
  for (const { held, what, answer } of told) {
    const thing = thingOf.get(held);
    if (!thing) continue;
    if (!thing.what.includes(what)) thing.what = flat(`${thing.what} · ${what}`, 600);
    // A timer has run once it fires, and not when it is made.
    if (thing.kind === 'timer' && answer !== undefined) thing.answer = answer;
  }
  for (const { does } of units) {
    const taken = new Map();
    does.sort((one, other) => one.line - other.line);
    for (const one of does) {
      const id = `${one.line} ${one.kind}`,
        nth = (taken.get(id) ?? 0) + 1;
      taken.set(id, nth);
      one.id = nth > 1 ? `${id} ${nth}` : id;
    }
  }
  return {
    ...{ units, uses, problems: program.problems },
    shaders: findFilters({
      ...{ ts, checker, sources: own, fileOf: one => key(one.fileName) },
      read: resourceReader(project.owner, resources)
    }),
    outside: [...outside.values()].sort((a, b) => (a.name < b.name ? -1 : 1))
  };
}
