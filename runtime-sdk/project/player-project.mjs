// SPDX-License-Identifier: Apache-2.0
// One engine and root scope belong to one project view. Only captured Egret commands cross the bridge.
import { SHARED_FRAME_PROFILE_2D, createEngine, createEngineForProfile, copyImageData2DPixels } from '@egret/engine';
import { createCapturedProjectEncoder } from '../scene/project-frame.mjs';
import { base64 } from '../scene/commands.mjs';
import { createPlayerRaster } from './player-raster.mjs';
import { createPlayerTextPages } from './player-text-pages.mjs';
import { createHostServices } from './host-services.mjs';
import { createPlayerAssets } from './player-text-assets.mjs';

import { createPlayerStorage } from './player-storage.mjs';
import { releaseDecoded } from './portable-images.mjs';

export function createPlayerProject(definition, native, composeWorld, extendServices, portableCapture = false, portableRaster, {transparentStage = Boolean(composeWorld),maxPageSlot=255,codedFrames=false} = {}) {
  if(!Number.isInteger(maxPageSlot)||maxPageSlot<32||maxPageSlot>255)throw RangeError("Invalid project page partition");
  // Ask the installed native library once. Older player archives have no probe.
  const version = typeof native.projectFrameVersion === 'function' ? native.projectFrameVersion() : 0;
  const maskVersion = typeof native.projectMaskVersion === 'function' ? native.projectMaskVersion() : 0;
  const clipVersion = typeof native.projectClipVersion === 'function' ? native.projectClipVersion() : 0;
  const tintVersion=typeof native.projectTintVersion==='function'?native.projectTintVersion():0;
  const subtreeEffects = Number.isInteger(version) && version >= 6;
  const capabilities = Object.freeze({ subtreeEffects, alphaMask:subtreeEffects && Number.isInteger(maskVersion) && maskVersion>=1,
    affineClip:Number.isInteger(version) && version>=7 && Number.isInteger(clipVersion) && clipVersion>=1, spineTintScreen:Number.isInteger(version)&&version>=8&&Number.isInteger(tintVersion)&&tintVersion>=1,
    groupErase:Number.isInteger(version)&&version>=8&&Number.isInteger(tintVersion)&&tintVersion>=2 });
  const encoder = createCapturedProjectEncoder(capabilities);
  const pageIds = new Map();
  const resident = new Map();
  const textPageIds = new Set();
  const lifetime = new AbortController();
  const editorEvents = new Map();
  let nextEditorId = 1;
  const { host, hostResult } = createHostServices(native, lifetime.signal);
  const editHost = portableCapture && typeof native.editorHost?.call === 'function' ? native.editorHost : host;
  const { assets, textResult } = createPlayerAssets(native, lifetime.signal);
  let playOwnsClock = false;
  let frameOptions = Object.freeze({
    width: definition.width, height: definition.height, clearColor: definition.clearColor ?? 0,
    clearAlpha: transparentStage ? 0 : 1, outputAlpha: transparentStage ? 'premultiplied' : 'opaque'
  });
  let engine, scope, game, opening, closing, retirement, frameId = 0;
  let paused = false, stopped = false, lastTime = -1, pagesReleased = 0;
  let anchor, simulationSeconds = 0, captured, isKept = false;
  let pageSnapshot;

  // The handle captures only its ID and its own identity. Keeping a stale handle
  // in a Scope cannot pin the pixels or evict a later publication of the same image.
  function pageHandle(id) {
    const handle = Object.freeze({
      release() {
        const current = resident.get(id);
        if (current?.handle !== handle) return false;
        if (!portableCapture) native.releasePage(id);
        pageIds.delete(current.image);
        resident.delete(id);
        pageSnapshot = undefined;
        pagesReleased++;
        return true;
      }
    });
    return handle;
  }

  function publishPage(id, image) {
    if (textPageIds.has(id)) throw new Error('Texture page belongs to an active text lease');
    return publish(id, image);
  }

  function reserveTextPage(minimum = 1) {
    let id = maxPageSlot;
    while (id >= minimum && (resident.has(id) || textPageIds.has(id))) id--;
    if (id < minimum) throw new Error('No free dynamic texture page');
    textPageIds.add(id);
    let handle;
    return {
      publish(image) { handle = publish(id, image); },
      release() {
        try { handle?.release(); } finally { textPageIds.delete(id); }
      }
    };
  }

  function publish(id, image) {
    if (stopped) throw new Error('Project closed');
    if (!Number.isInteger(id) || id < 1 || id > maxPageSlot) throw new RangeError('Texture page ID');
    const old = resident.get(id);
    if (old && old.image === image) return old.handle;
    if (pageIds.has(image)) throw new Error('Texture already bound to another page');
    if (!portableCapture) {
      const bytes = copyImageData2DPixels(image);
      native.page(id, image.width, image.height, typeof bytes.toBase64 === 'function' ? bytes.toBase64() : base64(bytes));
    }
    if (old) pageIds.delete(old.image);
    const handle = pageHandle(id);
    pageIds.set(image, id);
    const entry = { image, handle };
    if (portableCapture) entry.page = Object.freeze({
      slot: id, width: image.width, height: image.height, source: image,
      pixels: () => copyImageData2DPixels(image),
      uploaded: () => releaseDecoded(image)
    });
    resident.set(id, entry);
    pageSnapshot = undefined;
    return handle;
  }

  function disposeOnce() {
    retirement ??= Promise.resolve().then(async () => {
      const failures = [];
      let snapshot;
      try { await game?.close?.(); } catch (error) { failures.push(error); }
      try { scope?.dispose(); } catch (error) { failures.push(error); }
      try { await engine?.dispose(); } catch (error) { failures.push(error); }
      for (const { handle } of resident.values()) {
        try { handle.release(); } catch (error) { failures.push(error); }
      }
      try { snapshot = { ...game?.closedSnapshot?.(), pagesReleased }; }
      catch (error) { failures.push(error); }
      finally {
        encoder.clear();
        pageIds.clear();
        resident.clear();
        pageSnapshot = undefined;
        // The optional World3D capture owns a pooled draw list of the last scene.
        composeWorld = extendServices = undefined;
        engine = scope = game = captured = undefined;
      }
      if (failures.length) throw new AggregateError(failures, 'Project disposal failed');
      return snapshot;
    });
    return retirement;
  }

  function capture(elapsedMs) {
    if (stopped || !game) throw new Error('Project unavailable');
    if (!Number.isFinite(elapsedMs) || elapsedMs < 0) throw new RangeError('Frame clock');
    if (!paused && elapsedMs >= lastTime) {
      // Match the browser frame loop's default single capped step after a stall.
      const gap = anchor === undefined ? 0 : (elapsedMs - anchor) / 1000;
      simulationSeconds += Math.min(gap, 0.1, engine.clock.maxDeltaSeconds);
      anchor = lastTime = elapsedMs;
      if (!playOwnsClock) engine.advanceTime(simulationSeconds);
      isKept = false;
      game.update?.(elapsedMs);
      if (isKept && captured !== undefined) return captured;
    }
    return captured = engine.captureSharedFrame(frameOptions);
  }

  return Object.freeze({
    textResult, hostResult,
    ...(portableCapture && {
      capture,
      stage:() => frameOptions,
      // The layer owner may borrow the real page table while setup is awaiting GPU acknowledgement.
      layerPages(){if(stopped||!engine)throw Error('Project unavailable');return pageSnapshot??=Object.freeze([...resident.values()].map(entry=>entry.page));},
      currentPages() {
        if (stopped || !game) throw new Error('Project unavailable');
        // Keep stable page identities between frames. The portable renderer
        // republishes these same bytes whenever its GPU generation changes.
        pageSnapshot ??= Object.freeze([...resident.values()].map(entry => entry.page));
        return pageSnapshot;
      }
    }),
    ...(composeWorld && {
      worldGeometryBatch(epoch, frameId, ordinal) {
        if (stopped || !game) throw new Error('Project unavailable');
        return composeWorld.geometryBatch(epoch, frameId, ordinal);
      },
      recoverWorldFrame(epoch, frameId) {
        if (stopped || !game) throw new Error('Project unavailable');
        return composeWorld.recover(epoch, frameId);
      }
    }),
    start() {
      if (stopped) return Promise.reject(new Error('Project closed'));
      opening ??= (async () => {
        try {
          const port = {
            surface: {}, close: async () => {},
            setTimeout(callback, milliseconds) {
              const timer = setTimeout(callback, milliseconds);
              return () => clearTimeout(timer);
            }
          };
          // A renderer of the page that draws these frames itself, and mixes the codes of colours, takes only those that say so.
          engine = await (codedFrames ? createEngineForProfile({ host: {
            ...port, sharedFrameProfile: SHARED_FRAME_PROFILE_2D, sharedBlendSpace: 'srgb', renderSharedFrame() {}
          } }, SHARED_FRAME_PROFILE_2D) : createEngine({ host: port }));
          if (stopped) return;
          scope = engine.createScope();
          const raster = portableCapture && portableRaster ? portableRaster : createPlayerRaster(native, lifetime.signal);
          const services = {
            engine, scope, assets, host, capabilities, publishPage, signal: lifetime.signal,
            // A hosted Play controller drives this same engine with its scaled
            // clock. Select once during setup, before the first capture.
            ...(portableCapture && {usePlayClock(clearColor = frameOptions.clearColor) {
              if (game || stopped || playOwnsClock) throw Error('Play clock already selected or unavailable');
              if (!Number.isInteger(clearColor) || clearColor < 0 || clearColor > 0xffffff)
                throw RangeError('Invalid Play background');
              playOwnsClock = true;
              frameOptions = Object.freeze({...frameOptions,clearColor});
            },
            // For the update of a game that has drawn nothing since: the frame before is shown again, and none is captured.
            keepFrame() { isKept = true; },
            // The stage of a game that fills whatever surface its player has. The frames are of this size from here on.
            resizeStage({width, height}) {
              if (stopped) throw Error('Project closed');
              if (![width,height].every(side => Number.isInteger(side) && side > 0 && side <= 4096))
                throw RangeError('Invalid stage dimensions');
              frameOptions = Object.freeze({...frameOptions,width,height});
              captured = undefined;
            }}),
            publishTransientPage(image) {
              // App-declared classic image pages occupy 1..223. Dynamic PNG and text share the remaining slots.
              const reservation = reserveTextPage(Math.min(224,maxPageSlot-31));
              try { reservation.publish(image); return reservation; }
              catch (error) { reservation.release(); throw error; }
            },
            raster: raster && Object.freeze({ ...raster, ...createPlayerTextPages(engine, raster.drawText, reserveTextPage, lifetime.signal) }),
            storage: createPlayerStorage(native, lifetime.signal),
            music: Object.freeze({
              play(path, {loop = true, signal} = {}) {
                return host.call('egret.music.play', {path, loop}, signal);
              },
              stop() { return host.call('egret.music.stop', null); }
            }),
            waitForBack: signal => host.call('egret.waitForBack', null, signal),
            edit: text => native.edit(text),
            editText(options = {}, signal) {
              lifetime.signal.throwIfAborted();
              const text = options.text ?? '';
              if (typeof text !== 'string' || text.length > 8192) throw new RangeError('Expected up to 8192 UTF-16 units');
              const request = {text, multiline: options.multiline === true};
              if (options.inputMode !== undefined) {
                if (!['text','tel'].includes(options.inputMode)) throw new RangeError('Unsupported keyboard type');
                request.inputMode = options.inputMode;
              }
              if (options.maxLength !== undefined) {
                if (!Number.isInteger(options.maxLength) || options.maxLength < 1 || options.maxLength > 8192)
                  throw new RangeError('Expected a maximum of 1 through 8192 UTF-16 units');
                request.maxLength = options.maxLength;
              }
              if (options.digitsOnly === true) request.digitsOnly = true;
              // Only a host with `host.textEditorPassword` hides what is typed. Another one shows it.
              if (options.password === true) {
                if (request.multiline) throw new TypeError('A password has one line');
                request.password = true;
              }
              const {onFocus,onChange} = options;
              if (onFocus === undefined && onChange === undefined) return editHost.call('egret.editText',request,signal ?? lifetime.signal);
              if ((onFocus !== undefined && typeof onFocus !== 'function') || (onChange !== undefined && typeof onChange !== 'function'))
                throw new TypeError('Expected text editor callbacks');
              // The UI may report its last change after cancel or after a replacement dialog opens.
              // Keep the native session identity until this call settles and ignore aborted events.
              if (nextEditorId > 0x7fffffff) throw new RangeError('Text editor session limit reached');
              const id = nextEditorId++, session = {onFocus,onChange,signal,text,editor:undefined};
              request.editorId = id;
              // Only a host with `host.textEditorValue` has its field show what the game makes of the words.
              if (native.textEditorValueVersion?.() === 1) session.editor = Object.freeze({setText(value) {
                if (typeof value !== 'string' || value.length > 8192) throw new RangeError('Expected up to 8192 UTF-16 units');
                if (editorEvents.get(id) !== session || value === session.text) return;
                const was = session.text;
                session.text = value;
                // A host whose field has other words by now has told of them, or is about to.
                editHost.call('egret.setEditorText',{editorId:id,text:value,was},signal ?? lifetime.signal).catch(()=>{});
              }});
              editorEvents.set(id,session);
              try {
                return editHost.call('egret.editText',request,signal ?? lifetime.signal).finally(()=>editorEvents.delete(id));
              } catch(error) { editorEvents.delete(id);throw error; }
            },
            state: value => native.state(JSON.stringify(value)),
            playSound: path => native.playSound(path)
          };
          game = await definition.create(extendServices ? extendServices(services, id => resident.has(id)) : services);
          if (paused && !stopped) game.pause?.();
        } catch (error) {
          stopped = true;
          lifetime.abort();
          try { await disposeOnce(); }
          catch (cleanup) { throw new AggregateError([error, cleanup], 'Project initialization and disposal failed'); }
          throw error;
        }
      })();
      return opening;
    },
    frame(elapsedMs, epoch, previousFrameId) {
      const frame = encoder.encode(capture(elapsedMs), frameId, pageIds);
      const output = composeWorld ? composeWorld(game.world3D(), frame, pageIds, epoch, previousFrameId) : frame;
      frameId = (frameId + 1) >>> 0;
      return output;
    },
    input(event) {
      if (paused || stopped) return;
      if (event.type === 'editorFocus' || event.type === 'editorChange') {
        const session = editorEvents.get(event.id);
        if (!session || session.signal?.aborted) return;
        if (event.type === 'editorFocus') session.onFocus?.(session.editor);
        else if (typeof event.text === 'string') {
          session.text = event.text;
          session.onChange?.(event.text);
        }
        return;
      }
      game?.input?.(event);
    },
    pause() {
      if (!paused && !stopped) { paused = true; game?.pause?.(); }
    },
    resume() {
      if (paused && !stopped) { paused = false; anchor = undefined; game?.resume?.(); }
    },
    close() {
      if (closing) return closing;
      stopped = true;
      closing = Promise.resolve().then(async () => {
        try { await opening; } catch { /* Startup has initiated disposal. */ }
        return disposeOnce();
      });
      lifetime.abort();
      // A pending scope-owned acquisition may be what the factory is awaiting.
      if (!game) scope?.dispose();
      return closing;
    }
  });
}

export function installPlayerProject(definition) {
  const project = createPlayerProject(definition, globalThis.EgretNativePlayer);
  globalThis.EgretPlayerProject = project;
  return project;
}
