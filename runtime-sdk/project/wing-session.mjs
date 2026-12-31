// SPDX-License-Identifier: Apache-2.0
import * as core from '@egret/engine';
import * as kit from '@egret/engine/kit';
import * as scene from '@egret/engine/world3d';
import * as animation from '@egret/engine/animation';
import * as audio from '@egret/engine/audio';
import * as bitmapfont from '@egret/engine/bitmapfont';
import * as camera from '@egret/engine/camera';
import * as contacts from '@egret/engine/input';
import * as gamepad from '@egret/engine/input/gamepad';
import * as hover from '@egret/engine/input/hover';
import * as layout from '@egret/engine/layout';
import * as paragraph from '@egret/engine/paragraph';
import * as particles from '@egret/engine/particles';
import * as physics from '@egret/engine/physics2d';
import * as resources from '@egret/engine/resources';
import * as text from '@egret/engine/text';
import * as tilemap from '@egret/engine/tilemap';
import * as ui from '@egret/engine/ui';
import * as editing from '@egret/engine/ui/editing';
import * as semantics from '@egret/engine/ui/semantics';
import * as view from '@egret/engine/ui/view';
import * as viewSession from '@egret/engine/ui/view-session';
import * as video from '@egret/engine/video';
import {openSharedGame} from '@egret/native-game';
import {planScreen} from '@egret/native-world3d';
import * as sessions from '@egret/native-play3d-session';
import {wingAssets,wingHost} from './wing-assets.mjs';
import {wingBlend} from './wing-blend.mjs';
import {wingFrames} from './wing-frame.mjs';
import {wingGlyphFont} from './wing-glyphs.mjs';
import {surfaceHoverInput} from './wing-hover.mjs';
import {absentNames} from './wing-names.mjs';
import {pageFrames,wingBrowser,wingPage} from './wing-page.mjs';
import {wingPhotos} from './wing-photo.mjs';
import {wingCapabilities} from './wing-profile.mjs';
import {wingMeasureText,wingSkinUi} from './wing-skin.mjs';
import {wingTextInputs} from './wing-text-input.mjs';
import {wingWorld} from './wing-world.mjs';
import {wingVectors} from './wing-vector.mjs';

// The sessions and the loop are the player's own. Every other name of theirs is one that a game may import.
const {createPlaySession,createPlay3DSession,createBrowserFrameLoop,...helpers} = sessions;

// The ways of `fit` in which a stage fills its window, and the most units that a player's stage has along a side.
const FILLS = ['expand', 'fixedWidth', 'fixedHeight', 'fixedNarrow', 'fixedWide'], LONGEST = 4096;

// A single logical surface. Client coordinates have already been projected into
// the stage by the native player, including the platform's safe-area fit.
// A host's pointer is a finger unless it says the player has a mouse. As in a
// page, an error of a listener is told to `report` and stops nothing else.
function inputSurface(width, height, ports, report, pointer = 'touch') {
  const listeners = new Map(), contacts = new Map();
  let primary, resting;
  function removeEventListener(type, callback) {
    const held = listeners.get(type)?.get(callback);
    if (!held) return;
    listeners.get(type).delete(callback);
    held.signal?.removeEventListener('abort', held.cancel);
  }
  // The window hears of what happens to the canvas after it, and those of its listeners that ask for `capture` before.
  // `stopped` is 'here' for an event that goes no further than those who hear it, and 'now' for one that goes nowhere.
  function emit(type, sample) {
    const event = {type, target:surface, currentTarget:surface, defaultPrevented:false, stopped:undefined,
      preventDefault(){this.defaultPrevented = true;}, stopPropagation(){this.stopped ??= 'here';},
      stopImmediatePropagation(){this.stopped = 'now';}, ...sample};
    ports.events?.capture?.(event);
    for (const [callback, record] of event.stopped ? [] : [...(listeners.get(type) ?? [])]) {
      if (event.stopped === 'now') break;
      if (listeners.get(type)?.get(callback) !== record) continue;
      if (record.once) removeEventListener(type, callback);
      try {
        if (typeof callback === 'function') callback.call(surface, event);
        else callback.handleEvent(event);
      } catch (error) { report(error); }
    }
    if (!event.stopped) ports.events?.emit(type,event);
    return event;
  }
  const surface = {
    width, height, clientWidth:width, clientHeight:height,
    get ownerDocument(){return ports.document;},
    getBoundingClientRect(){return {width,height,x:0,y:0,left:0,top:0,right:width,bottom:height};},
    addEventListener(type, callback, {once, signal} = {}) {
      if (!callback || signal?.aborted || listeners.get(type)?.has(callback)) return;
      if (!listeners.has(type)) listeners.set(type, new Map());
      const cancel = () => removeEventListener(type, callback);
      listeners.get(type).set(callback, {cancel, once, signal});
      signal?.addEventListener('abort', cancel, {once:true});
    },
    removeEventListener
  };
  const modifiers = ({shiftKey = false, ctrlKey = false, altKey = false, metaKey = false}) => ({shiftKey, ctrlKey, altKey, metaKey});
  function input(sample) {
    const {type, id, x, y, pointerType = pointer, button = type === 'move' ? -1 : 0, buttons, timestamp} = sample;
    if (!Number.isSafeInteger(id) || id < 1 || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const prior = contacts.get(id);
    if (type === 'down') {
      if (prior || contacts.size >= 64) return;
      if (!contacts.size) primary = id;
    } else if (!prior || !['move','up','cancel'].includes(type)) return;
    const end = type === 'cancel' || type === 'up';
    if (end) contacts.delete(id);
    else contacts.set(id,{x,y,pointerType});
    emit('pointer' + type, {
      pointerId:id, pointerType, isPrimary:id === primary, clientX:x, clientY:y, button,
      buttons:buttons ?? (end ? 0 : 1), movementX:x - (prior?.x ?? x), movementY:y - (prior?.y ?? y), ...modifiers(sample),
      timeStamp:timestamp ?? performance.now()
    });
    resting &&= {x,y};
  }
  // The mouse while it presses nothing on the surface: a page tells where it is, that it came and that it left.
  function hover(sample) {
    const {type, id, x, y, buttons = 0, timestamp} = sample, prior = resting;
    if (contacts.has(id) || !Number.isFinite(x) || !Number.isFinite(y) || (type === 'leave' && !prior)) return;
    const event = {pointerId:id, pointerType:'mouse', isPrimary:true, clientX:x, clientY:y, button:-1, buttons,
      movementX:x - (prior?.x ?? x), movementY:y - (prior?.y ?? y), ...modifiers(sample), timeStamp:timestamp ?? performance.now()};
    resting = type === 'leave' ? undefined : {x,y};
    if (!prior) for (const kind of ['pointerover','pointerenter']) emit(kind, event);
    for (const kind of resting ? ['pointermove'] : ['pointerout','pointerleave']) emit(kind, event);
  }
  // Its wheel, in the pixels of a page. True when a listener prevented what a page would do by itself.
  function wheel(sample) {
    const {x, y, deltaX, deltaY, timestamp} = sample;
    return emit('wheel', {clientX:x, clientY:y, deltaX, deltaY, deltaZ:0, deltaMode:0, button:0, buttons:0, ...modifiers(sample),
      timeStamp:timestamp ?? performance.now()}).defaultPrevented;
  }
  // A key as the DOM gives it, to the listeners of the surface: Play's
  // keyboard and the game's own. True when a listener prevented its default.
  function key(type, sample) {
    if ((type !== 'down' && type !== 'up') || sample === null || typeof sample !== 'object') return false;
    const {code, key, repeat = false, shiftKey = false, altKey = false, ctrlKey = false, metaKey = false} = sample;
    if (typeof code !== 'string' || typeof key !== 'string' || !code || !key) return false;
    return emit(type === 'down' ? 'keydown' : 'keyup', {
      code, key, repeat:repeat === true, shiftKey:shiftKey === true, altKey:altKey === true,
      ctrlKey:ctrlKey === true, metaKey:metaKey === true, location:0, isComposing:false, timeStamp:performance.now()
    }).defaultPrevented;
  }
  return {
    surface, input, hover, wheel, key,
    /** Where the mouse is, while it is over the surface. */
    get resting(){return resting;},
    /** Its size in units of the stage, and in pixels: a game reads from the two how fine its edges can be, as in a page. */
    resizeSurface(next, pixels) {
      ({width,height} = next);
      Object.assign(surface,{width:pixels.width,height:pixels.height,clientWidth:width,clientHeight:height});
    },
    pause() {
      for (const [id, point] of [...contacts]) input({type:'cancel',id,...point});
      resting = undefined;
      emit('blur');
    },
    resume() { emit('focus'); },
    resized() { emit('resize'); },
    dispose() {
      contacts.clear();
      for (const map of listeners.values()) for (const {cancel} of map.values()) cancel();
      listeners.clear();
    }
  };
}

// The player's capture owns the only engine tick. Never schedule browser frames
// or present from here. Native presentation and geometry recovery follow capture.
// The loop is the engine's own, given the frames of the player, so that a game steps
// as often and tells of its frames as in a page.
function framePump(ports) {
  let loop, callback, failure, hasDrawn = false, isDrawing = false;
  return {
    get isDrawing(){return isDrawing;},
    createLoop({engine, onError, ...hooks}) {
      let passed = 0;
      return loop = createBrowserFrameLoop({...hooks,
        engine:{
          clock:engine.clock,
          advanceTime(seconds) {
            ports.events?.emit('tick',{dt:seconds - passed});
            passed = seconds;
            engine.advanceTime(seconds);
          },
          renderSharedFrame(frame) {
            isDrawing = hasDrawn = true;
            try { return engine.renderSharedFrame(frame); }
            finally { isDrawing = false; }
          }
        },
        onError(error) {
          failure = {error};
          onError?.(error);
        },
        requestFrame(next) { callback = next; return 1; },
        cancelFrame() { callback = undefined; }
      });
    },
    /** The time until the next frame is no time of the game. */
    reset() {
      if (loop?.state !== 'running') return;
      loop.stop();
      loop.start();
    },
    /** Takes a frame of the display. False where the game draws nothing new in it, as one before the next is due. */
    update(now) {
      const next = callback;
      if (next === undefined) return true;
      callback = failure = undefined;
      hasDrawn = false;
      next(now);
      if (failure) throw failure.error;
      return hasDrawn;
    }
  };
}

/** The most pixels that a page gives a canvas which is as sharp as its screen. */
const MOST_PIXELS = 5.5e6;

/** How many dots a player shows of a unit of the stage at most: two, unless it says otherwise. */
const densityOf = ({textDensity:given}) => typeof given === 'number' && Number.isFinite(given) && given >= 1 && given <= 4 ? given : 2;

/** After how many frames the description of an interface is made where nothing reads it. */
const DESCRIBED = 60;
/**
 * The trees that describe the interface of a game. A page gives them to a screen reader with every frame. No native
 * player has one, and in a full interface this takes a fifth of the time of the scripts, so a tree is made here when it
 * is read, and once a second for what observes it.
 */
function semanticsWhenRead() {
  const behind = new WeakMap();
  return {
    createUiSemantics(options) {
      const tree = semantics.createUiSemantics(options);
      let isBehind = false;
      function publish(...revision) {
        isBehind = false;
        return tree.publish(...revision);
      }
      const now = () => { if (isBehind) publish(); };
      const read = Object.freeze({
        get state() { return tree.state; },
        get size() { return tree.size; },
        get snapshot() {
          now();
          return tree.snapshot;
        },
        perform(...action) {
          now();
          return tree.perform(...action);
        },
        publish, add:tree.add, observe:tree.observe, onClose:tree.onClose, dispose:tree.dispose
      });
      behind.set(read, () => { isBehind = true; });
      return read;
    },
    /** The tree as the frames of a game get it, which look at nothing that they publish. */
    forFrames(tree) {
      const fallBehind = behind.get(tree);
      let turns = 0;
      return fallBehind === undefined ? tree : Object.freeze(Object.create(tree, {publish:{value:(...revision) => {
        if (turns++ % DESCRIBED === 0) tree.publish(...revision);
        else fallBehind();
      }}}));
    }
  };
}

async function run(host, services, {width,height,mode,background = 0,language,start, shaders}, world, frames, {readText,spare,...media}) {
  const spatial = mode === '3d';
  const hostPorts = {host};
  // A desktop host has a keyboard and a mouse: keys reach Play, a click is a
  // mouse's, and hints start in the keyboard's words.
  const desk = host.keyboardAndMouse === true;
  const inputs = inputSurface(width,height,hostPorts,report,desk ? 'mouse' : 'touch');
  const {surface,input,hover:hovered,wheel,key,pause,resume,resizeSurface,resized,dispose} = inputs;
  hostPorts.canvas = surface;
  const pump = framePump(hostPorts), page = pageFrames(report);
  // The canvas of a page is read for a photograph. This one has no dots, and paints what is on the stage on another.
  const photos = wingPhotos({capture:options => services.engine.captureSharedFrame(options),
    createCanvas:(width, height) => hostPorts.createCanvas(width, height)});
  surface.photograph = photos.take;
  const design = {width,height};
  let active, attachedSun, setupFailure, drawn, fitStage, hoverInput, requested = false, closed = false;
  // Native atlas labels rasterize at the host's text density. Measure with
  // the same provider synchronously so setup can place text before texture
  // upload.
  const density = densityOf(host);
  // An error that stops nothing is told where a page tells its own.
  function report(error, level = 'error') {
    if (globalThis.console) globalThis.console[level](error);
    else services.state({wingLog:{level,message:String(error).slice(0,1024)}});
  }
  const {pointer,createAtlasLabel} = services.views;
  /** The mouse over the display objects of the game, made for the first that asks for it. */
  const hoverOver = desk ? () => hoverInput ??= surfaceHoverInput({engine:services.engine,scope:services.views.scope,width,height},surface,report)
    : () => undefined;
  // The canvases that the game paints on measure words as its labels do.
  const measureText = hostPorts.measureText = wingMeasureText(services.raster,density,language);
  const textInputs = wingTextInputs({stage:services.engine.stage,scope:services.views.scope,pointer,createAtlasLabel,measureText,
    graphemes:services.raster.graphemes,keys:desk,typing:desk ? host.typing : undefined,report,
    hidesPassword:host.sharedGameCapabilities?.includes('host.textEditorPassword') === true,
    editText:host.sharedGameCapabilities?.includes('host.textEditor') ? services.editText : undefined});

  let shape = '';
  /** The shape of the mouse, as the game asks for it by the style of its canvas or of its page. */
  function showCursor() {
    const {resting} = inputs, {canvas, document} = hostPorts;
    if (resting === undefined) return;
    const asked = [canvas,document?.body,document?.documentElement].map(node => node?.style?.cursor).find(value => value && value !== 'inherit');
    // A picture has the name of a usual shape after it, and none is drawn here.
    const next = textInputs.contains(resting.x,resting.y) ? 'text' : String(asked ?? 'auto').split(',').at(-1).trim();
    if (next !== shape) host.setCursor(shape = next);
  }

  /** Where the stage goes: over the whole surface of a player that tells its size, as in a page, and else as it was designed. */
  function planStage({fit, portrait, insets, orientation = 'any', background:color = background}) {
    // As in a page, a stage reaches under a notch and a home bar where the viewport of its page has `viewport-fit=cover`.
    // One made for an orientation has bars in a window of the other, as in a page beside a mouse.
    host.viewport?.cover?.({whole:hostPorts.covers?.() ?? true, color,
      shape:orientation === 'any' ? undefined : orientation === 'portrait' && portrait || design});
    const box = host.viewport?.current;
    if (box === undefined) return planScreen({box:design, design, insets});
    // A package in which one of these ways is written has the whole surface, without bars. A game that asks for bars all
    // the same has more of its stage at the edges instead.
    const plan = planScreen({box, design, portrait, fit:FILLS.includes(fit) ? fit : 'expand', insets:insets ?? box.insets,
      uiScale:{min:Math.max(box.width, box.height) / LONGEST}}), {width, height, safe} = plan;
    // The surface may be a part of a unit larger than the stage. What covers all of it ends with the stage.
    return {...plan, safe:{...safe, x:Math.min(safe.x, width), y:Math.min(safe.y, height)}};
  }

  async function startFlat(options) {
    let screen;
    const {pixelRatio:asked,wholeScale} = options;
    // `'screen'` counts the pixels that a page shows of a unit. Here it is the density of the player, as if nothing were asked.
    const pixelRatio = wholeScale ? asked ?? 1 : asked === undefined || asked === 'screen' ? density : asked;
    /** As many pixels as a page gives the canvas of a game that asks for these, up to those of a canvas that a page keeps. */
    function pixelsOf({width,height,scale}) {
      const box = host.viewport?.current,
        ratio = spatial ? 1 : typeof asked === 'number' ? asked : wholeScale ? 1 : box === undefined ? 2 :
          asked === undefined ? Math.min(2,box.pixelRatio) :
          Math.min(Math.ceil(scale*box.pixelRatio - 1e-6),Math.sqrt(MOST_PIXELS/(width*height)));
      return {width:Math.ceil(width*ratio),height:Math.ceil(height*ratio)};
    }
    fitStage = isOpen => {
      screen = planStage(options);
      resizeSurface(screen,pixelsOf(screen));
      if (host.viewport === undefined) return;
      world?.resize(screen);
      try { services.resizeStage(screen); }
      catch (error) {
        // The stage has its size by now. What fails is the game that hears of it, and in a page that stops nothing else.
        if (!isOpen) throw error;
        report(error);
      }
    };
    fitStage();
    frames.begin(services.engine.captureSharedFrame({...services.views.frame, ...(spatial ? {clearAlpha:0} :
      {clearColor:options.background ?? background, outputAlpha:'opaque'})}));
    const told = new Set();
    frames.onWarning = warning => {
      // Nothing on the screen says why it stays as it was, so the log of the player does, once for each reason.
      const {code,message,cause} = warning;
      if (!told.has(code)) report([message, (cause?.cause ?? cause)?.message].filter(Boolean).join(' '), 'warn');
      told.add(code);
      options.onWarning?.(warning);
    };
    if (host.shaders2D) host.shaders2D.onRefused = frames.unshaded;
    if (options.blendSpace !== 'linear') frames.blend = wingBlend(services.sharedGameCapabilities.includes('ui.spineTintScreen'),services.sharedGameCapabilities.includes('ui.groupErase'));
    const browser = wingBrowser({screen:()=>screen,createAtlasLabel,labels:()=>services.views.diagnostics().labels,usage:frames.usage,isDrawing:()=>pump.isDrawing,shaders:host.shaders2D,prepare:frames.prepare});
    const game = {
      ...services.views, ...media, ...browser,
      get unitsPerCssPixel(){return browser.unitsPerCssPixel;},
      get hover(){return hoverOver();},
      createGlyphFont:options=>wingGlyphFont(services,media,options),
      // Play text and its asynchronous atlas display must retire together.
      // The native UI scope closes on host abort, before project teardown.
      engine:services.engine, scope:services.views.scope, stage:services.engine.stage,
      get frame(){return services.views.frame;}, get screen(){return screen;},
      toStage(x,y){return {x,y};},
      dispose
    };
    // Authored scene changes often discard the restart promise. A native
    // player has no window-level unhandledrejection reporter; preserve the
    // original setup error for its next capture unless a retry supersedes it.
    async function setup(game) {
      setupFailure = undefined;
      try { await options.setup?.(game); }
      catch (error) { setupFailure = {error}; throw error; }
    }
    return createPlaySession({...options,setup,pixelRatio},{
      game, surface, events:surface, storage:services.storage,
      createLoop:pump.createLoop, mixer:hostPorts.audio, ...(desk && {pointer:'fine'}),
      wakePage:{document:hostPorts.document,navigator:hostPorts.navigator ?? {}},
      measureTextInk(lines,{family,size,weight,italic}) {
        const runs = lines.map(text=>({text,fontFamily:family,size:size*density,weight,italic}));
        return services.raster.measureTextInk(runs).map(m=>({
          width:m.width/density, actualBoundingBoxLeft:-m.left/density, actualBoundingBoxRight:m.right/density,
          actualBoundingBoxAscent:-m.top/density, actualBoundingBoxDescent:m.bottom/density
        }));
      }
    });
  }

  async function attachWorld(options) {
    if (typeof options.world !== 'function') throw TypeError('Expected an attached Wing world');
    const app = await world.attach({canvas:surface}).ready;
    return startFlat({...options,transparent:true,async setup(game) {
      await options.setup?.(game);
      const {scene,camera,sun} = options.world();
      attachedSun = sun;
      app.show(scene,camera);
    }});
  }

  const described = semanticsWhenRead();
  async function launch(kind, options, attached = false) {
    if (closed || requested) throw Error('Wing requires one game per native session');
    if (kind !== mode || options?.width !== width || options?.height !== height)
      throw Error('Wing game mode or dimensions differ from the native manifest');
    requested = true;
    if (options.semantics) options = {...options, semantics:described.forFrames(options.semantics)};
    services.usePlayClock(spatial ? 0 : options.background);
    active = await (attached ? attachWorld(options) : spatial ? createPlay3DSession(options, startFlat, world.attach) : startFlat(options));
    if (closed) {
      await active.dispose();
      throw Error('Wing game was closed while starting');
    }
    return active;
  }
  const play = options => launch('2d', options);
  const play3d = options => launch('3d', options);
  const play3dAttached = options => launch('3d', options, true);
  const egret = {
    ...absentNames(mode, shaders !== undefined), ...core, ...kit, ...animation, ...audio, ...bitmapfont, ...camera, ...contacts, ...editing, ...gamepad,
    ...hover, ...layout, ...paragraph, ...particles, ...physics, ...resources, ...semantics, ...shaders, ...text, ...tilemap, ...ui, ...video,
    ...view, ...viewSession, ...(spatial && scene), ...helpers, ...wingPage({services,surface,ports:hostPorts,textInputs}),
    ...(desk && {createBrowserHoverInput:options => surfaceHoverInput(options,surface,report)}),
    play, play3d, play3dAttached, createUiSemantics:described.createUiSemantics, createSkinUi:wingSkinUi({measureText,textInput:textInputs.create,readText,report}),
    loadTexture3D:media.loadTexture3D, loadGltfFromUrl3D:media.loadGltfFromUrl3D,
    browserSaveStorage:() => services.storage,
    reportMemoryPressure:level => { if (level === 'moderate' || level === 'critical') spare(level); }
  };
  async function close() {
    if (closed) return;
    closed = true;
    try { await active?.dispose(); }
    finally {
      textInputs.dispose();
      photos.dispose(Error('The game was closed before its photograph was ready'));
      page.dispose();
      world?.dispose();
      dispose();
    }
  }
  try {
    await start({play,play3d,play3dAttached,services,egret,hostPorts});
    if (!active) throw Error('Wing entry must await wingPlay or wingPlay3d');
    return {
      input, ...(desk && {hover:hovered,wheel,key,typing:textInputs.key}),
      pause(){pump.reset(); textInputs.pause(); pause();},
      resume(){pump.reset(); drawn = undefined; resume();},
      ...(host.viewport !== undefined && {resize() {
        fitStage(true);
        resized();
      }}),
      update(now) {
        if (setupFailure) throw setupFailure.error;
        const began = performance.now(), hasDrawn = pump.update(now);
        page.draw(now);
        textInputs.frame(now-(drawn ?? now));
        photos.work(began, now-(drawn ?? now));
        if (host.setCursor) showCursor();
        drawn = now;
        if (!hasDrawn && frames.canKeep()) services.keepFrame();
      }, close,
      ...(spatial && {world3D:() => world.world3D(active.sun ?? attachedSun), worldPages:world.worldPages})
    };
  } catch (error) {
    try { await close(); }
    catch (cleanup) { throw new AggregateError([error,cleanup], 'Wing failed to start and close'); }
    throw error;
  }
}

/** Every open runs the original program again with a fresh native player and controller. */
export async function openWingGame(host, project, options = {}) {
  const {width,height,mode,background = 0} = project;
  host = wingHost(host);
  // A reference page draws the live scene and camera. Only a native compositor
  // sends geometry buffers, shadow descriptors, UV transforms and billboard packets.
  const liveView = mode === '3d' && options.world3D?.kind === 'browser' &&
    typeof options.present === 'function' && host.sharedGameCapabilities === undefined;
  const adaptations = new Set();
  const requires = wingCapabilities(mode).filter(id => !liveView || ![
    'world3d.residentGeometry', 'world3d.streamGeometry', 'world3d.composableAdvancedShadows',
    'world3d.composableUvTransform', 'world3d.composableBillboards'
  ].includes(id));
  let hooks;
  if (mode === '3d' && project.materialHooks) {
    for (const [name,flag] of [['metal','composableMetalHooks'],['glsl','composableGlslHooks']]) {
      if (project.materialHooks[name] && host.sharedGameCapabilities?.includes('world3d.' + flag)) {
        hooks = {flag, declarations:project.materialHooks[name]};
        requires.push('world3d.' + flag);
        break;
      }
    }
  }
  function report(name) {
    if (adaptations.has(name)) return;
    adaptations.add(name);
    options.onAdaptation?.(name);
  }
  // A page that presents a 2D game itself mixes the codes of all its colours, which a native player does for plain
  // frames alone. It takes the frames as they are captured.
  const blendSpace = mode === '2d' && options.present !== undefined && [...options.capabilities ?? []].includes('ui.srgbBlend') ? 'srgb' : 'linear';
  if (blendSpace === 'srgb') requires.push('ui.srgbBlend');
  const memory = host.textureMemory ?? {managed:false};
  let compact, frames, world, trimAssets, assetReport;
  /** Memory is short, as the system or the game itself says. What else listens for it in the scripts hears of it too. */
  function spare(level) {
    trimAssets();
    frames.trim(level);
    globalThis[Symbol.for('egret.engine.memoryPressure')]?.(level);
  }
  const game = await openSharedGame({
    width, height, clearColor:background, blendSpace, requires,
    create(services) {
      const {publish,takePage,isReady,trim,report:reportAssets,...media} = wingAssets(services,project.assets,mode === '3d',memory);
      trimAssets = trim;
      assetReport = reportAssets;
      compact = wingVectors(services);
      frames = wingFrames(services,{publish,currentPages:()=>game.currentPages(),report,density:densityOf(host),memory,takePage,isReady});
      if (mode === '3d') world = wingWorld(services,width,height,report,hooks,
        host.worldAdaptiveAnisotropy===true,host.worldMaterialCache===true);
      return run(host,services,project,world,frames,{...media,spare});
    }
  }, host, {
    // What the player can do besides is there for the game too, such as the network of a package that lists its servers.
    ...options, capabilities:options.capabilities ?? host.sharedGameCapabilities, subtreeEffects:true,
    ...(mode === '3d' && !liveView && {world3D:{kind:'native',compose:current => world.compose(current)}})
  });
  const currentPages = () => frames.blend.pages(frames.hold());
  return Object.freeze({...game,get width(){return game.width;},get height(){return game.height;},
    get pages(){return currentPages();},currentPages,get adaptations(){return [...adaptations];},
    // What the player asks of a game that shares its graphics card and its memory: see `portable-scene.mjs`.
    ...(memory.managed && {
      pageRefused:page=>frames.refuse(page),
      pagesLost:()=>frames.renew(),
      textureMemory:()=>({...frames.memory(),...assetReport()})
    }),
    memoryPressure:spare,
    capture:tick=>frames.draw(tick,()=>game.capture(tick),frame=>compact(frames.blend(frame)))});
}
