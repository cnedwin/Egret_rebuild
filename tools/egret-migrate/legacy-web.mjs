// SPDX-License-Identifier: Apache-2.0
// Shared display bindings for admitted legacy 2D projects and the browser host entry.
import { createClassicFilters, engineShaders } from './compat/filters.mjs';
import { createLegacyOrder } from './compat/legacy-order.mjs';
import { createRenderDiagnostics } from './compat/render-diagnostics.mjs';
import { createClassicEditor, browserClassicEditor, TextFieldInputType, TextFieldType } from './compat/text-input.mjs';
import { bitmapFontResources, classicBitmapTextClass } from './compat/bitmap-label.mjs';
import { captureTextFlow, HtmlTextParser, layoutTextFlow, richTextEvent } from './compat/rich-text.mjs';
import {
  BitmapFillMode,
  BlendMode,
  CapsStyle,
  EventPhase,
  GradientType,
  HorizontalAlign,
  JointStyle,
  VerticalAlign,
  legacyTouchEvent
} from './compat/display-options.mjs';
import { createLegacyMovieClips, createPagedBitmap } from './compat/movieclip.mjs';
import { browserAtlasRaster } from './compat/text-atlas.mjs';
import { classicImageLoader } from './compat/image-loader.mjs';
import { createChunkedSpriteSheet, createLegacyTextures } from './compat/legacy-textures.mjs';
import { createLegacyPixelHit } from './compat/legacy-pixel.mjs';
import { createFrameEvents } from './compat/frame-events.mjs';
import { installProjectMethods, readProjectMethod } from './compat/project-methods.mjs';
import { extendProjectBindings } from './compat/project-bindings.mjs';
import { browserClassicMusic, classicSoundResource, createClassicSoundClass } from './compat/sound.mjs';
import { createResourceReads } from './compat/resource-reads.mjs';
import { createResourceCatalog } from './compat/resource-catalog.mjs';
import { ByteArray, Endian } from './compat/protocol.mjs';
import { browserEnvironment, createHashDomain, legacyHost, stagePolicy } from './compat/host-environment.mjs';
import { createLegacyGameServices } from './compat/game-services.mjs';
import { browserTransport, createLegacyTransport } from './compat/transport.mjs';
import { createLegacyEui } from './legacy-eui.mjs';
import { createLegacyBones } from './legacy-bones.mjs';
import { createLegacyParticles } from './compat/particles.mjs';
import { installEuiSemanticsOverlay } from './compat/eui-semantics.mjs';
const added = 'addedToStage';
const removed = 'removedFromStage';
const tap = 'touchTap';

function refuse(code, message) {
  throw Object.assign(new Error(message), { code });
}

function projectStorage(storage, projectId) {
  const prefix = 'egret7:legacy:' + projectId + ':';
  return Object.freeze({
    getItem(key) {
      try {
        return storage()?.getItem(prefix + String(key)) ?? null;
      } catch {
        return null;
      }
    },
    setItem(key, value) {
      try {
        const target = storage();
        if (target === undefined) return false;
        target.setItem(prefix + String(key), String(value));
        return true;
      } catch {
        return false;
      }
    },
    removeItem(key) {
      try {
        storage()?.removeItem(prefix + String(key));
      } catch {
        // The old storage interface cannot remove a key when the host denies access.
      }
    }
  });
}

function localPath(value) {
  return (
    typeof value === 'string' &&
    !/[:\\?#%\u0000-\u001f]/.test(value) &&
    value.split('/').every(part => part !== '' && part !== '.' && part !== '..')
  );
}

function stripUrlQuery(url) {
  if (typeof url !== 'string') return url;
  const q = url.indexOf('?');
  return q >= 0 ? url.slice(0, q) : url;
}

function parseXmlDocument(text, doc) {
  if (doc?.defaultView?.DOMParser) {
    return new doc.defaultView.DOMParser().parseFromString(String(text), 'text/xml');
  }
  return String(text);
}

function resourcesFor(
  sdk,
  game,
  readAsset,
  plan,
  textures,
  textureTypes,
  bitmapFonts,
  sheetPlans,
  moviePages,
  EventDispatcher,
  LegacyEvent,
  observe,
  callLater,
  ports,
  reportError
) {
  const dispatcher = new EventDispatcher();
  const ResourceEvent = Object.freeze({
    CONFIG_COMPLETE: 'configComplete',
    CONFIG_LOAD_ERROR: 'configLoadError',
    GROUP_COMPLETE: 'groupComplete',
    GROUP_PROGRESS: 'groupProgress',
    GROUP_LOAD_ERROR: 'groupLoadError',
    ITEM_LOAD_ERROR: 'itemLoadError'
  });
  const emit = (type, fields = {}) => {
    if (game.scope.signal.aborted) return;
    const event = Object.assign(new LegacyEvent(type), fields);
    dispatcher.dispatchEvent(event);
  };
  const declared = new Map();
  const groups = new Map();
  const sheets = new Map(sheetPlans.map(item => [item.name, item]));
  const paged = new Map(moviePages.map(page => [page.texture, page]));
  const aliases = new Map(sheetPlans.flatMap(item => item.subkeys.map(key => [key, item.name])));
  const frameOf = name => {
    if (aliases.has(name)) return [aliases.get(name), name];
    if (declared.has(name) || typeof name !== 'string') return undefined;
    const dot = name.indexOf('.');
    if (dot > 0 && sheets.has(name.slice(0, dot))) return [name.slice(0, dot), name.slice(dot + 1)];
    return undefined;
  };
  for (const item of plan?.resources ?? []) {
    if (
      declared.has(item.name) ||
      !localPath(item.url) ||
      !['image', 'json', 'text', 'xml', 'bin', 'font', 'sound'].includes(item.type)
    ) {
      refuse('LEGACY_WEB_RESOURCE_UNSUPPORTED', 'Resource declaration is outside the migration profile.');
    }
    declared.set(item.name, item);
  }
  for (const group of plan?.groups ?? []) {
    if (groups.has(group.name) || !group.keys.every(key => declared.has(key))) {
      refuse('LEGACY_WEB_RESOURCE_UNSUPPORTED', 'Resource group contains an unknown declaration.');
    }
    groups.set(group.name, group.keys);
  }

  const reads = createResourceReads(game.scope.signal);
  const releases = new WeakMap();
  const ready = new Map();
  const pending = new Map();
  const generations = new Map();
  function watch(key) {
    let identity = generations.get(key);
    if (!identity) {
      identity = {};
      generations.set(key, identity);
    }
    const active = () => !game.scope.signal.aborted && generations.get(key) === identity;
    return {
      active,
      check() {
        requireOpen();
        if (!active()) refuse('LEGACY_RESOURCE_RETIRED', 'The requested resource was released.');
      }
    };
  }
  let configured = false;

  async function read(item, generation) {
    const leaf = open => reads.read(item.name, generation, open);
    const sheetPlan = sheets.get(item.name);
    if (sheetPlan) {
      const page = await load(sheetPlan.page);
      generation.check();
      const lease = textures.get(page);
      const frames = sheetPlan.frames.map(frame => {
        const rotated = frame.rotated === true;
        return {
          name: frame.name,
          x: frame.x,
          y: frame.y,
          width: rotated ? frame.height : frame.width,
          height: rotated ? frame.width : frame.height,
          layout: {
            sourceWidth: frame.sourceWidth,
            sourceHeight: frame.sourceHeight,
            trimX: frame.offsetX,
            trimY: frame.offsetY,
            packedRotation: rotated ? 90 : 0
          }
        };
      });
      const sheet = game.scope.use(createChunkedSpriteSheet(sdk, lease, frames, 'trim-rotation-v1'));
      const values = new Map(
        sheetPlan.frames.map(frame => {
          const value = textureTypes.adopt(
            lease,
            { sheet, name: frame.name, page: lease, frame },
            frame.scale9Grid ?? item.scale9Grid
          );
          return [frame.name, value];
        })
      );
      const resource = Object.freeze({ getTexture: name => values.get(name) ?? null });
      releases.set(resource, () => {
        for (const value of values.values()) textureTypes.retire(value, false);
        sheet.dispose();
      });
      return resource;
    }
    if (paged.has(item.name)) {
      const { width, height, tiles } = paged.get(item.name);
      if (
        ![width, height].every(n => Number.isSafeInteger(n) && n > 0 && n <= 8192) ||
        !Array.isArray(tiles) ||
        !tiles.length ||
        tiles.length > 64
      )
        refuse('LEGACY_WEB_RESOURCE_UNSUPPORTED', 'Invalid paged texture.');
      const acquired = [];
      try {
        for (const tile of tiles) {
          if (
            !localPath(tile.url) ||
            ![tile.x, tile.y, tile.left, tile.top, tile.width, tile.height].every(Number.isSafeInteger) ||
            tile.x < 0 ||
            tile.y < 0 ||
            tile.width < 1 ||
            tile.height < 1 ||
            tile.x + tile.width > width ||
            tile.y + tile.height > height ||
            ![0, 1].includes(tile.left) ||
            ![0, 1].includes(tile.top)
          )
            refuse('LEGACY_WEB_RESOURCE_UNSUPPORTED', 'Invalid atlas tile rectangle.');
          const lease = await leaf(() => game.loadTexture(tile.url));
          acquired.push({ ...tile, lease });
          if (tile.left + tile.width > lease.value.width || tile.top + tile.height > lease.value.height)
            refuse('LEGACY_WEB_RESOURCE_UNSUPPORTED', 'Atlas tile exceeds its decoded image.');
        }
        const texture = Object.freeze({ textureWidth: width, textureHeight: height });
        textures.set(texture, { width, height, tiles: acquired });
        releases.set(texture, () => {
          textures.delete(texture);
          for (const tile of acquired) tile.lease.release();
        });
        return texture;
      } catch (error) {
        for (const tile of acquired) tile.lease.release();
        throw error;
      }
    }
    if (item.type === 'image') {
      const lease = await leaf(() => game.loadTexture(item.url));
      let grid = item.scale9Grid ?? item.scale9grid;
      if (typeof grid === 'string') {
        const parts = grid.split(',').map(s => Number(s.trim()));
        if (parts.length === 4 && parts.every(n => Number.isFinite(n) && n >= 0))
          grid = { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
        else grid = undefined;
      }
      const resource = textureTypes.adopt(lease, undefined, grid);
      releases.set(resource, () => {
        textureTypes.retire(resource, true);
        lease.release();
      });
      return resource;
    }
    if (item.type === 'sound') {
      if (!ports.loadSound) refuse('LEGACY_SOUND_UNAVAILABLE', 'Install the soundtrack provider for this host.');
      const output = await leaf(() => ports.loadSound(item.url));
      const resource = classicSoundResource(output, EventDispatcher, game.scope, reportError, item.soundType);
      releases.set(resource, resource.close);
      return resource;
    }
    if (item.type === 'font') {
      const data = await leaf(() => readAsset(item));
      generation.check();
      const prefix = item.url.slice(0, item.url.lastIndexOf('/') + 1);
      let pageUrls;
      if (Array.isArray(item.pages) && item.pages.length) {
        if (item.pages.some(p => !localPath(p) || !p.toLowerCase().endsWith('.png')))
          refuse('LEGACY_BITMAP_FONT_INVALID', 'Expected local PNG font pages.');
        pageUrls = item.pages;
      } else if (typeof data === 'string') {
        if (!sdk.parseBitmapFont)
          refuse(
            'LEGACY_BITMAP_FONT_PROFILE_REQUIRED',
            'Build the browser engine with pack-single-file.mjs --with migrate-full (or --with bitmapfont).'
          );
        const parsed = sdk.parseBitmapFont(data);
        const rawPages = parsed.pages.map(p => (typeof p === 'string' ? p : p?.file));
        if (!rawPages.length || rawPages.some(p => !localPath(p) || !p.toLowerCase().endsWith('.png')))
          refuse('LEGACY_BITMAP_FONT_INVALID', 'Expected local PNG font pages.');
        pageUrls = rawPages.map(p => prefix + p);
      } else {
        if (typeof data?.file !== 'string' || !localPath(data.file) || !data.file.toLowerCase().endsWith('.png'))
          refuse('LEGACY_BITMAP_FONT_INVALID', 'Expected a local PNG font page.');
        pageUrls = [prefix + data.file];
      }
      const resource = await bitmapFonts.load(data, pageUrls, url => leaf(() => game.loadTexture(url)));
      releases.set(resource.value, resource.dispose);
      return resource.value;
    }
    if (item.type === 'xml') {
      const text = await leaf(() => readAsset({ ...item, type: 'text' }));
      return ports.parseXml ? ports.parseXml(text) : String(text);
    }
    const value = await leaf(() => readAsset(item));
    const playback = plan.bones7?.byName.get(item.name);
    if (playback) {
      // Admit both extra reads through the same RES generation, without taking
      // another page lease or scheduling a second animation clock.
      generation.check();
      const document = await leaf(() => readAsset({ name: item.name, type: 'json', url: playback.document }));
      generation.check();
      const atlas = await leaf(() => readAsset({ name: item.name, type: 'text', url: playback.atlas }));
      generation.check();
      plan.bones7.rigs.set(value, { snapshot: JSON.stringify(value), rig: plan.bones7.compile(document, atlas) });
    }
    return value;
  }

  function requireOpen() {
    if (game.scope.signal.aborted) throw game.scope.signal.reason ?? new Error('Legacy resource owner closed');
  }
  function load(name, directUrl = false) {
    requireOpen();
    if (!configured && !directUrl) refuse('LEGACY_WEB_CONFIG_REQUIRED', 'Load the admitted configuration first.');
    const frame = frameOf(name);
    if (frame)
      return load(frame[0]).then(sheet => {
        const value = sheet.getTexture(frame[1]);
        if (value === null) refuse('LEGACY_WEB_RESOURCE_UNKNOWN', 'Unknown sheet frame: ' + name);
        return value;
      });
    name = catalog.resolveName(name) ?? name;
    const item = declared.get(name);
    if (item === undefined) refuse('LEGACY_WEB_RESOURCE_UNKNOWN', 'Unknown resource: ' + name);
    if (ready.has(name)) return Promise.resolve(ready.get(name));
    if (!pending.has(name)) {
      const generation = watch(name);
      const request = read(item, generation)
        .then(value => {
          if (pending.get(name) !== request || game.scope.signal.aborted) {
            releases.get(value)?.();
            throw new Error('Legacy resource was released during loading: ' + name);
          }
          ready.set(name, value);
          return value;
        })
        .catch(error => {
          generation.check();
          throw error;
        })
        .finally(() => {
          if (pending.get(name) === request) pending.delete(name);
        });
      pending.set(name, request);
    }
    return pending.get(name);
  }

  function unload(name) {
    generations.delete(name);
    reads.retire(name);
    const loading = pending.delete(name);
    if (!ready.has(name)) return loading;
    const value = ready.get(name);
    ready.delete(name);
    releases.get(value)?.();
    return true;
  }
  const catalog = createResourceCatalog({
    declared,
    groups,
    sheets,
    frameOf,
    localPath,
    load: key => load(key, true),
    unload,
    root: plan?.root,
    requireOpen,
    watch,
    onError: resItem => emit(ResourceEvent.ITEM_LOAD_ERROR, { groupName: '', resItem })
  });
  game.scope.signal.addEventListener(
    'abort',
    () => {
      pending.clear();
      generations.clear();
      for (const key of ready.keys()) unload(key);
      catalog.close();
    },
    { once: true }
  );
  const rawGetResByUrl = catalog.api.getResByUrl;
  return Object.freeze({
    ...catalog.api,
    ResourceItem: Object.freeze({
      TYPE_XML: 'xml',
      TYPE_IMAGE: 'image',
      TYPE_BIN: 'bin',
      TYPE_TEXT: 'text',
      TYPE_JSON: 'json',
      TYPE_SHEET: 'sheet',
      TYPE_FONT: 'font',
      TYPE_SOUND: 'sound'
    }),
    getResByUrl(url, compFunc, thisObject, type = '') {
      const task = rawGetResByUrl(stripUrlQuery(url), compFunc, thisObject, type);
      if (compFunc) {
        void task.catch(error => {
          if (error !== null && error?.code !== 'LEGACY_RESOURCE_RETIRED' && error?.code !== 'SCOPE_CLOSED') {
            observe(Promise.reject(error));
          }
        });
      }
      return task;
    },
    profile() {
      requireOpen();
      const snapshot = Object.freeze({
        declared: declared.size,
        groups: groups.size,
        ...catalog.counts(),
        ready: ready.size,
        pending: pending.size,
        reads: reads.snapshot(),
        host: Object.freeze(ports.resourceUsage?.() ?? {})
      });
      ports.environment?.logger?.log?.('RES.profile ' + JSON.stringify(snapshot));
      return snapshot;
    },
    setMaxLoadingThread: reads.setLimit,
    ResourceEvent,
    addEventListener: dispatcher.addEventListener.bind(dispatcher),
    removeEventListener: dispatcher.removeEventListener.bind(dispatcher),
    loadConfig(url, root) {
      if (game.scope.signal.aborted) return Promise.reject(game.scope.signal.reason);
      const cleanUrl = stripUrlQuery(url);
      const admittedConfigs = plan?.admittedConfigs ?? (plan?.configUrl ? [plan.configUrl] : []);
      // The classic assets manager accepts directory roots with or without the final separator.
      const sameRoot = root === plan?.root || (typeof root === 'string' && root !== '' && root + '/' === plan?.root);
      if (plan === undefined || !admittedConfigs.includes(cleanUrl) || !sameRoot) {
        const failure = Promise.resolve().then(() => {
          emit(ResourceEvent.CONFIG_LOAD_ERROR, { groupName: '', itemsLoaded: 0, itemsTotal: 0, resItem: null });
          refuse('LEGACY_WEB_CONFIG_UNSUPPORTED', 'Only the configuration admitted by migration can be loaded.');
        });
        // Event-driven 5.x clients often leave the returned promise unobserved.
        if (dispatcher.hasEventListener(ResourceEvent.CONFIG_LOAD_ERROR)) void failure.catch(() => {});
        return failure;
      }
      configured = true;
      const task = Promise.resolve().then(() => emit(ResourceEvent.CONFIG_COMPLETE));
      if (dispatcher.hasEventListener(ResourceEvent.CONFIG_COMPLETE)) observe(task);
      return task;
    },
    getRes(name) {
      const frame = frameOf(name);
      return frame
        ? (ready.get(frame[0])?.getTexture(frame[1]) ?? null)
        : (ready.get(catalog.resolveName(name)) ?? null);
    },
    getResAsync(name, callback, receiver) {
      let handledByCallback = false;
      const run = async () => {
        requireOpen();
        const key = catalog.resolveName(name);
        if (key === undefined) {
          if (callback) {
            handledByCallback = true;
            callback.call(receiver, null, name);
          }
          refuse('LEGACY_WEB_RESOURCE_UNKNOWN', 'Unknown resource: ' + name);
        }
        const cached = ready.has(key);
        const generation = watch(key);
        let value;
        try {
          value = await load(name);
        } catch (error) {
          requireOpen();
          generation.check();
          emit(ResourceEvent.ITEM_LOAD_ERROR, { groupName: '', resItem: declared.get(key) });
          generation.check();
          if (callback) {
            handledByCallback = true;
            callback.call(receiver, null, name);
            throw null;
          }
          throw error;
        }
        requireOpen();
        generation.check();
        if (callback && cached && value)
          callLater(() => {
            if (generation.active()) callback.call(receiver, value, name);
          });
        else callback?.call(receiver, value, name);
        return value;
      };
      const task = run();
      if (callback) {
        void task.catch(error => {
          if (!handledByCallback && error?.code !== 'LEGACY_RESOURCE_RETIRED' && error?.code !== 'SCOPE_CLOSED') {
            observe(Promise.reject(error));
          }
        });
      }
      return task;
    },
    loadGroup(name, _priority, reporter) {
      let reportedFailure;
      let handled = false;
      const notifyFailure = (error, completed, total) => {
        reportedFailure = error;
        handled = dispatcher.hasEventListener(ResourceEvent.GROUP_LOAD_ERROR);
        emit(ResourceEvent.GROUP_LOAD_ERROR, { groupName: name, itemsLoaded: completed, itemsTotal: total });
      };
      const run = async () => {
        requireOpen();
        const keys = groups.get(name);
        if (keys === undefined) {
          const error = Object.assign(new Error('Unknown resource group: ' + name), {
            code: 'LEGACY_WEB_GROUP_UNKNOWN'
          });
          notifyFailure(error, 0, 0);
          throw error;
        }
        let completed = 0;
        const results = await Promise.allSettled(
          keys.map(async key => {
            try {
              await load(key);
            } catch (error) {
              requireOpen();
              if (error?.code === 'LEGACY_RESOURCE_RETIRED') throw error;
              if (groups.get(name) !== keys)
                refuse('LEGACY_RESOURCE_RETIRED', 'The resource group was replaced while it was loading.');
              emit(ResourceEvent.ITEM_LOAD_ERROR, {
                groupName: name,
                resItem: declared.get(key),
                itemsLoaded: completed,
                itemsTotal: keys.length
              });
              throw error;
            }
            requireOpen();
            completed++;
            if (groups.get(name) !== keys) return;
            emit(ResourceEvent.GROUP_PROGRESS, { groupName: name, itemsLoaded: completed, itemsTotal: keys.length });
            requireOpen();
            reporter?.onProgress(completed, keys.length);
          })
        );
        requireOpen();
        const failed = results.find(result => result.status === 'rejected');
        if (failed) {
          if (failed.reason?.code !== 'LEGACY_RESOURCE_RETIRED') notifyFailure(failed.reason, completed, keys.length);
          throw failed.reason;
        }
        if (!catalog.groupLoaded(name, keys))
          refuse('LEGACY_RESOURCE_RETIRED', 'The resource group was replaced while it was loading.');
        emit(ResourceEvent.GROUP_COMPLETE, { groupName: name, itemsLoaded: completed, itemsTotal: keys.length });
      };
      const handlesFailure = dispatcher.hasEventListener(ResourceEvent.GROUP_LOAD_ERROR);
      const task = Promise.resolve().then(run);
      if (handlesFailure || dispatcher.hasEventListener(ResourceEvent.GROUP_COMPLETE))
        observe(
          task.catch(error => {
            // A retired load rejects its own promise, but cannot fail a newer
            // load of the same group through an event-based startup observer.
            if (error?.code === 'LEGACY_RESOURCE_RETIRED' || error?.code === 'SCOPE_CLOSED') return;
            if (!handlesFailure || !handled || error !== reportedFailure) throw error;
          })
        );
      return task;
    },
    isGroupLoaded(name) {
      return groups.get(name)?.every(key => ready.has(catalog.resolveName(key))) ?? false;
    }
  });
}

function installClassicGraphics(raw, resolveLease, recordOp) {
  const proto = Object.getPrototypeOf(raw);
  Object.assign(raw, {
    lineStyle(thickness, color = 0, alpha = 1, pixelHintingOrOpts, _scaleMode, caps, joints, miterLimit, lineDash) {
      let opts;
      if (pixelHintingOrOpts && typeof pixelHintingOrOpts === 'object') {
        opts = pixelHintingOrOpts;
      } else {
        opts = {
          ...(caps ? { caps } : {}),
          ...(joints ? { joints } : {}),
          ...(miterLimit !== undefined ? { miterLimit } : {}),
          ...(Array.isArray(lineDash) ? { dash: lineDash } : {})
        };
      }
      proto.lineStyle.call(raw, thickness, color, alpha, opts);
      recordOp?.({ op: 'lineStyle', thickness, color, alpha, opts });
      return raw;
    },
    beginFill(color, alpha = 1) {
      proto.beginFill.call(raw, color, alpha);
      recordOp?.({ op: 'beginFill', color, alpha });
      return raw;
    },
    endFill() {
      proto.endFill.call(raw);
      recordOp?.({ op: 'endFill' });
      return raw;
    },
    clear() {
      proto.clear.call(raw);
      recordOp?.({ op: 'clear' });
      return raw;
    },
    beginBitmapFill(textureOrData, matrix, repeat = true) {
      const lease = resolveLease(textureOrData) ?? textureOrData;
      proto.beginBitmapFill.call(raw, lease, matrix, repeat);
      recordOp?.({ op: 'beginBitmapFill', repeat });
      return raw;
    },
    beginGradientFill(type, colors, alphas, ratios, matrix) {
      proto.beginGradientFill.call(raw, type, colors, alphas, ratios, matrix);
      recordOp?.({ op: 'beginGradientFill', type, colors, alphas, ratios, matrix });
      return raw;
    },
    drawRect(x, y, w, h) {
      proto.drawRect.call(raw, x, y, w, h);
      recordOp?.({ op: 'drawRect', x, y, w, h });
      return raw;
    },
    drawRoundRect(x, y, w, h, ew, eh = ew) {
      proto.drawRoundRect.call(raw, x, y, w, h, ew, eh);
      recordOp?.({ op: 'drawRoundRect', x, y, w, h, ew, eh });
      return raw;
    },
    drawCircle(x, y, r) {
      proto.drawCircle.call(raw, x, y, r);
      recordOp?.({ op: 'drawCircle', x, y, r });
      return raw;
    },
    drawEllipse(x, y, w, h) {
      proto.drawEllipse.call(raw, x, y, w, h);
      recordOp?.({ op: 'drawEllipse', x, y, w, h });
      return raw;
    },
    drawArc(x, y, r, startAngle, endAngle, anticlockwise = false) {
      proto.drawArc.call(raw, x, y, r, startAngle, endAngle, anticlockwise);
      recordOp?.({ op: 'drawArc', x, y, r, startAngle, endAngle, anticlockwise });
      return raw;
    },
    moveTo(x, y) {
      proto.moveTo.call(raw, x, y);
      recordOp?.({ op: 'moveTo', x, y });
      return raw;
    },
    lineTo(x, y) {
      proto.lineTo.call(raw, x, y);
      recordOp?.({ op: 'lineTo', x, y });
      return raw;
    },
    curveTo(cx, cy, ax, ay) {
      proto.curveTo.call(raw, cx, cy, ax, ay);
      recordOp?.({ op: 'curveTo', cx, cy, ax, ay });
      return raw;
    },
    cubicCurveTo(cx1, cy1, cx2, cy2, ax, ay) {
      proto.cubicCurveTo.call(raw, cx1, cy1, cx2, cy2, ax, ay);
      recordOp?.({ op: 'cubicCurveTo', cx1, cy1, cx2, cy2, ax, ay });
      return raw;
    }
  });
  return raw;
}

/** Shared display, RES, EUI and event bindings. Host ports own I/O and native lifecycle events. */
export function createLegacyBindings(sdk, game, options, ports) {
  const identity = createHashDomain();
  const classicFilters = createClassicFilters(
    game.scope.signal,
    ports.sharedEffects === true,
    identity.HashObject,
    engineShaders(sdk)
  );
  const frameEvents = createFrameEvents(
    game,
    () => stage,
    error => report(error),
    sdk.observeDisplay
  );
  const textures = new WeakMap();
  const bitmapFonts = bitmapFontResources(sdk, identity.HashObject);
  const atlasFields = new WeakMap();
  const graphicsLogs = new WeakMap();
  const order = createLegacyOrder(sdk, game, ports.onBeforeLegacyDraw);
  const textureTypes = createLegacyTextures(
    sdk,
    game,
    textures,
    identity.HashObject,
    ports,
    observe,
    node => atlasFields.get(node)?.(),
    node => node instanceof Container && !(node instanceof Bitmap) && !(node instanceof TextField),
    order.flush
  );
  const staged = sdk.createEventType(added);
  const unstaged = sdk.createEventType(removed);
  const complete = sdk.createEventType('complete');
  const creationComplete = sdk.createEventType('creationComplete');
  const change = sdk.createEventType('change');
  const changing = sdk.createEventType('changing', { cancelable: true });
  const itemTap = sdk.createEventType('itemTap');
  const collectionChange = sdk.createEventType('collectionChange');
  const propertyChange = sdk.createEventType('propertyChange');
  const types = new Map([
    [added, staged],
    [removed, unstaged],
    ['complete', complete],
    ['creationComplete', creationComplete],
    ['change', change],
    ['changing', changing],
    ['itemTap', itemTap],
    ['collectionChange', collectionChange],
    ['propertyChange', propertyChange],
    [tap, game.pointer.events.tap]
  ]);
  const pointerTypes = new Set([tap, 'touchReleaseOutside']);
  for (const [legacy, kind] of [
    ['touchBegin', 'begin'],
    ['touchMove', 'move'],
    ['touchEnd', 'end'],
    ['touchCancel', 'cancel']
  ]) {
    if (game.pointer.events[kind] !== undefined) types.set(legacy, game.pointer.events[kind]);
    pointerTypes.add(legacy);
  }
  const manualTypes = new Map();
  const activeLegacy = new WeakMap();
  const targets = new WeakMap();
  const prevented = new WeakSet();
  const nativeEvents = new WeakMap();

  function eventType(type, bubbles, cancelable, scripted = false) {
    if (typeof type !== 'string' || !type || type.length > 256)
      refuse('LEGACY_WEB_EVENT_UNSUPPORTED', 'Invalid legacy event name.');
    const fixed = types.get(type);
    if (!scripted && fixed && fixed.bubbles === bubbles && fixed.cancelable === cancelable) return fixed;
    let variants = manualTypes.get(type);
    if (!variants) {
      if (manualTypes.size >= 1024) refuse('LEGACY_WEB_EVENT_UNSUPPORTED', 'Too many custom event names.');
      manualTypes.set(type, (variants = new Map()));
    }
    const key = Number(scripted) * 4 + Number(bubbles) * 2 + Number(cancelable);
    if (!variants.has(key)) variants.set(key, sdk.createEventType(type, { bubbles, cancelable }));
    return variants.get(key);
  }

  function descriptors(type) {
    if (pointerTypes.has(type))
      return [
        ...(types.has(type) ? [types.get(type)] : []),
        eventType(type, false, false, true),
        eventType(type, false, true, true),
        eventType(type, true, false, true),
        eventType(type, true, true, true)
      ];
    if (type === added || type === removed) return [types.get(type)];
    return [
      eventType(type, false, false),
      eventType(type, false, true),
      eventType(type, true, false),
      eventType(type, true, true)
    ];
  }

  // Pools are local to this game and keyed by the requested class, including subclasses.
  const pools = new WeakMap();
  const borrowed = new WeakMap();
  const released = new WeakSet();

  class LegacyEvent {
    static create(EventClass, type, bubbles = false, cancelable = false) {
      if (EventClass !== LegacyEvent && !(EventClass?.prototype instanceof LegacyEvent))
        refuse('LEGACY_WEB_EVENT_POOL', 'Expected a legacy event class.');
      const cached = pools.get(EventClass)?.pop();
      const event = cached ?? new EventClass(type, bubbles, cancelable);
      if (cached) {
        released.delete(event);
        event.type = type;
        event.bubbles = Boolean(bubbles);
        event.cancelable = Boolean(cancelable);
        prevented.delete(event);
      }
      borrowed.set(event, EventClass);
      return event;
    }
    static release(event) {
      const EventClass = borrowed.get(event);
      if (!EventClass || activeLegacy.has(event))
        refuse('LEGACY_WEB_EVENT_POOL', 'Release a pooled event exactly once, after dispatch.');
      borrowed.delete(event);
      released.add(event);
      event.clean();
      let pool = pools.get(EventClass);
      if (!pool) pools.set(EventClass, (pool = []));
      if (pool.length < 64) pool.push(event);
    }
    clean() {
      this.data = null;
      targets.set(this, null);
    }
    static dispatchEvent(target, type, bubbles = false, data = undefined) {
      const event = LegacyEvent.create(LegacyEvent, type, bubbles);
      try {
        // Follow the documented data parameter even on SDK revisions that lost it.
        event.data = data;
        return target.dispatchEvent(event);
      } finally {
        LegacyEvent.release(event);
      }
    }
    get hashCode() {
      return this.$hashCode;
    }
    constructor(type, bubbles = false, cancelable = false, data = undefined) {
      identity.stamp(this);
      this.type = type;
      this.bubbles = Boolean(bubbles);
      this.cancelable = Boolean(cancelable);
      this.data = data;
    }
    get target() {
      return activeLegacy.get(this)?.target ?? targets.get(this);
    }
    get currentTarget() {
      return activeLegacy.get(this)?.currentTarget ?? null;
    }
    get eventPhase() {
      const phase = activeLegacy.get(this)?.eventPhase;
      return phase === 'capturing'
        ? EventPhase.CAPTURING_PHASE
        : phase === 'bubbling'
          ? EventPhase.BUBBLING_PHASE
          : EventPhase.AT_TARGET;
    }
    stopPropagation() {
      activeLegacy.get(this)?.stopPropagation();
    }
    stopImmediatePropagation() {
      activeLegacy.get(this)?.stopImmediatePropagation();
    }
    preventDefault() {
      if (this.cancelable) prevented.add(this);
      activeLegacy.get(this)?.preventDefault();
    }
    isDefaultPrevented() {
      return prevented.has(this) || Boolean(activeLegacy.get(this)?.defaultPrevented);
    }
  }
  Object.assign(LegacyEvent, {
    ADDED: 'added',
    REMOVED: 'removed',
    RENDER: 'render',
    ENDED: 'ended',
    LEAVE_STAGE: 'leaveStage',
    ADDED_TO_STAGE: added,
    REMOVED_FROM_STAGE: removed,
    COMPLETE: 'complete',
    SOUND_COMPLETE: 'soundComplete',
    LOOP_COMPLETE: 'loopComplete',
    ENTER_FRAME: 'enterFrame',
    ACTIVATE: 'activate',
    DEACTIVATE: 'deactivate',
    CONNECT: 'connect',
    CLOSE: 'close',
    CHANGE: 'change',
    FOCUS_IN: 'focusIn',
    FOCUS_OUT: 'focusOut',
    CHANGING: 'changing',
    RESIZE: 'resize'
  });
  const TouchEvent = legacyTouchEvent(LegacyEvent);
  const TextEvent = richTextEvent(LegacyEvent);
  class FocusEvent extends LegacyEvent {}
  const editor = createClassicEditor(
    game.scope.signal,
    ports.openEditor,
    (field, type) => {
      field.dispatchEvent(type === 'change' ? new LegacyEvent(type, true) : new FocusEvent(type, true));
    },
    report
  );
  const opening = [];
  const labels = new WeakMap();
  let booting = true;
  let stage;
  let ui;

  function report(error) {
    if (typeof options.onError === 'function') options.onError(error);
    else if (ports.reportError) ports.reportError(error);
    else throw error;
  }

  function observe(task) {
    if (booting) {
      opening.push(task);
      void task.catch(() => {});
    } else void task.catch(report);
  }

  function stageOf(node) {
    for (let at = node; at !== undefined && at !== null; at = at.parent)
      if (at === stage && stage.parent === game.stage) return stage;
    return null;
  }

  function subtree(node) {
    const pending = [node];
    const nodes = [];
    while (pending.length > 0) {
      const current = pending.pop();
      nodes.push(current);
      if (current instanceof sdk.DisplayObjectContainer)
        for (let child = current.numChildren - 1; child >= 0; child--) pending.push(current.getChildAt(child));
    }
    return nodes;
  }

  // A detached classic node may not belong to an Engine yet. Keep only its request until
  // it enters the stage. The controller observes visual edits and chooses when to draw directly.
  const bitmapCaches = typeof sdk.cacheAsBitmap === 'function' ? new WeakMap() : undefined;
  function enterCache(node) {
    if (!bitmapCaches?.has(node) || bitmapCaches.get(node) || game.scope.signal.aborted) return;
    try {
      bitmapCaches.set(node, sdk.cacheAsBitmap(game.engine, game.scope, node));
    } catch (error) {
      // A refused optimization must leave the live subtree in place. A later request may retry.
      if (!['DISPLAY_OBSERVER_LIMIT', 'RENDER_TARGET_PENDING', 'RENDER_TARGET_UNSUPPORTED'].includes(error?.code))
        throw error;
    }
  }
  function leaveCache(node) {
    const cache = bitmapCaches?.get(node);
    if (cache) {
      cache.dispose();
      bitmapCaches.set(node, undefined);
    }
  }

  // The engine admits and commits a transfer atomically. Expose the old edge
  // only for synchronous departure signals, never before a failed insertion.
  let departure;
  function onOldRoute(node, parent, send, left) {
    departure = { node, parent, left };
    try {
      send();
    } finally {
      departure = undefined;
    }
  }

  // Reentrant edits must use the actual parent. Restore an interrupted listener's
  // view afterwards only if that child did not move again and the route is acyclic.
  function committedEdit(edit) {
    if (!departure) return edit();
    const current = departure;
    departure = undefined;
    const destination = current.node.parent;
    try {
      return edit();
    } finally {
      if (!current.node.isDisposed && !current.parent.isDisposed && current.node.parent === destination) {
        let at = current.parent;
        while (at && at !== current.node) at = at.parent;
        if (!at) departure = current;
      }
    }
  }

  function moveOnStage(node, previous, oldParent, destination, finishReparent) {
    finishReparent?.();
    if (node.isDisposed || node.parent !== destination || oldParent === destination) return;
    const current = stageOf(node);
    if (oldParent) {
      onOldRoute(node, oldParent, () => {
        if (node.willTrigger?.(LegacyEvent.REMOVED)) node.dispatchEventWith(LegacyEvent.REMOVED, true);
      });
      if (previous) {
        const left = new Set();
        for (const child of subtree(node)) {
          if (node.isDisposed || node.parent !== destination) return;
          if (child.isDisposed || stageOf(child) !== current) continue;
          // On a same-stage move preserve the EUI bindings and texture leases.
          if (!current) {
            leaveCache(child);
            ui?.leave?.(child);
            labels.get(child)?.leave();
          }
          if (!child.isDisposed && stageOf(child) === current) {
            onOldRoute(node, oldParent, () => child.dispatchEvent(new sdk.Event(unstaged, undefined)), left);
            // The next descendant still sees its old stage but its ancestors have already left.
            left.add(child);
          }
        }
      }
    }
    if (!destination || node.isDisposed || node.parent !== destination) return;
    if (node.willTrigger?.(LegacyEvent.ADDED)) node.dispatchEventWith(LegacyEvent.ADDED, true);
    if (!current || node.isDisposed || node.parent !== destination) return;
    ui?.beginMount();
    try {
      for (const child of subtree(node)) {
        if (child.isDisposed || stageOf(child) !== current) continue;
        if (!previous) {
          enterCache(child);
          child.syncLegacyMask?.();
          ui?.enter(child);
          labels.get(child)?.enter();
        }
        if (!child.isDisposed && stageOf(child) === current) child.dispatchEvent(new sdk.Event(staged, undefined));
      }
    } finally {
      ui?.endMount();
    }
  }

  const withEvents = Base =>
    class extends Base {
      constructor(...args) {
        super(...args);
        identity.stamp(this);
      }
      get hashCode() {
        return this.$hashCode;
      }
      #listeners = [];

      get stage() {
        return departure?.left?.has(this) ? null : stageOf(this);
      }

      addEventListener(type, handler, receiver, capture = false, priority = 0) {
        const eventDescriptors = descriptors(type);
        if (eventDescriptors.length === 0 || typeof handler !== 'function') {
          refuse('LEGACY_WEB_EVENT_UNSUPPORTED', 'Unsupported legacy listener: ' + type);
        }
        if (
          this.#listeners.some(
            entry =>
              entry.type === type &&
              entry.handler === handler &&
              entry.receiver === receiver &&
              entry.capture === capture
          )
        )
          return;

        const removers = eventDescriptors.map(descriptor =>
          this.on(
            descriptor,
            event => {
              // In 5.x non-bubbling events do not visit ancestor capture listeners.
              if (!descriptor.bubbles && capture && !pointerTypes.has(type)) return;
              let adapted = event.payload instanceof LegacyEvent ? event.payload : nativeEvents.get(event);
              if (!adapted) {
                if (pointerTypes.has(type)) {
                  const contact = event.payload;
                  adapted = new TouchEvent(
                    type,
                    descriptor.bubbles,
                    descriptor.cancelable,
                    contact.globalX,
                    contact.globalY,
                    contact.session.pointerId
                  );
                  adapted.touchDown = type === 'touchBegin' || type === 'touchMove';
                } else adapted = new LegacyEvent(type, descriptor.bubbles, descriptor.cancelable, event.payload);
                for (const key of [
                  'item',
                  'itemIndex',
                  'itemRenderer',
                  'kind',
                  'location',
                  'oldLocation',
                  'items',
                  'oldItems',
                  'property'
                ])
                  if (event.payload && Object.hasOwn(event.payload, key)) adapted[key] = event.payload[key];
                nativeEvents.set(event, adapted);
              }
              const wasActive = activeLegacy.has(adapted);
              activeLegacy.set(adapted, event);
              targets.set(adapted, event.target);
              try {
                const result = ui ? ui.callGame(handler, receiver, adapted) : handler.call(receiver, adapted);
                if (result && typeof result.then === 'function') observe(Promise.resolve(result));
              } catch (error) {
                if (booting) observe(Promise.reject(error));
                else report(error);
              } finally {
                if (!wasActive) activeLegacy.delete(adapted);
              }
            },
            { capture, priority }
          )
        );
        const remove = () => {
          for (const off of removers) off();
        };
        this.#listeners.push({ type, handler, receiver, capture, remove });
        if ((type === LegacyEvent.ENTER_FRAME || type === LegacyEvent.RENDER) && Base !== sdk.EventDispatcher)
          frameEvents.track(this, type);
      }

      once(type, handler, receiver, capture = false, priority = 0) {
        const wrapper = event => {
          this.removeEventListener(type, wrapper, receiver, capture);
          return handler.call(receiver, event);
        };
        this.addEventListener(type, wrapper, receiver, capture, priority);
      }

      removeEventListener(type, handler, receiver, capture = false) {
        const index = this.#listeners.findIndex(
          entry =>
            entry.type === type && entry.handler === handler && entry.receiver === receiver && entry.capture === capture
        );
        if (index >= 0) this.#listeners.splice(index, 1)[0].remove();
        if (
          (type === LegacyEvent.ENTER_FRAME || type === LegacyEvent.RENDER) &&
          Base !== sdk.EventDispatcher &&
          !this.hasEventListener(type)
        )
          frameEvents.untrack(this, type);
      }

      hasEventListener(type) {
        return this.#listeners.some(entry => entry.type === type);
      }

      willTrigger(type) {
        for (let cur = this; cur != null; cur = cur.parent) if (cur.hasEventListener?.(type)) return true;
        return false;
      }

      dispatchEventWith(type, bubbles = false, data, cancelable = false) {
        return this.dispatchEvent(new LegacyEvent(type, bubbles, cancelable, data));
      }

      dispatchEvent(event) {
        if (!(event instanceof LegacyEvent)) return super.dispatchEvent(event);
        if (released.has(event)) refuse('LEGACY_WEB_EVENT_POOL', 'Cannot dispatch a released event.');
        if (
          (pointerTypes.has(event.type) && !(event instanceof TouchEvent)) ||
          event.type === added ||
          event.type === removed ||
          activeLegacy.has(event)
        )
          refuse(
            'LEGACY_WEB_EVENT_UNSUPPORTED',
            'Unsupported manual engine event or recursive dispatch: ' + event.type
          );
        const descriptor = eventType(event.type, event.bubbles, event.cancelable, pointerTypes.has(event.type));
        const native = new sdk.Event(descriptor, event);
        activeLegacy.set(event, native);
        targets.set(event, this);
        try {
          return super.dispatchEvent(native) && !prevented.has(event);
        } finally {
          activeLegacy.delete(event);
        }
      }
    };

  const degToRad = Math.PI / 180;
  const radToDeg = 180 / Math.PI;

  const BasePoint =
    sdk.Point ??
    class {
      constructor(x = 0, y = 0) {
        this.x = x;
        this.y = y;
      }
    };
  const BaseRectangle =
    sdk.Rectangle ??
    class {
      constructor(x = 0, y = 0, width = 0, height = 0) {
        this.x = x;
        this.y = y;
        this.width = width;
        this.height = height;
      }
    };
  const BaseMatrix =
    sdk.Matrix ??
    class {
      constructor(a = 1, b = 0, c = 0, d = 1, tx = 0, ty = 0) {
        this.a = a;
        this.b = b;
        this.c = c;
        this.d = d;
        this.tx = tx;
        this.ty = ty;
      }
    };

  const pointPool = [];
  class Point extends BasePoint {
    static create(x = 0, y = 0) {
      const pt = pointPool.pop();
      if (pt) {
        pt.x = x;
        pt.y = y;
        return pt;
      }
      return new Point(x, y);
    }
    static release(pt) {
      if (pt instanceof Point && pointPool.length < 256) {
        pt.x = 0;
        pt.y = 0;
        pointPool.push(pt);
      }
    }
  }

  const rectPool = [];
  class Rectangle extends BaseRectangle {
    static create(x = 0, y = 0, width = 0, height = 0) {
      const rect = rectPool.pop();
      if (rect) {
        rect.x = x;
        rect.y = y;
        rect.width = width;
        rect.height = height;
        return rect;
      }
      return new Rectangle(x, y, width, height);
    }
    static release(rect) {
      if (rect instanceof Rectangle && rectPool.length < 256) {
        rect.x = 0;
        rect.y = 0;
        rect.width = 0;
        rect.height = 0;
        rectPool.push(rect);
      }
    }
  }

  const matrixPool = [];
  class Matrix extends BaseMatrix {
    // The two have changed places in Egret 7: a classic `append` adds a change before those that are there.
    append(a, b, c, d, tx, ty) {
      return super.prepend(a, b, c, d, tx, ty);
    }
    prepend(a, b, c, d, tx, ty) {
      return super.append(a, b, c, d, tx, ty);
    }
    static create(a = 1, b = 0, c = 0, d = 1, tx = 0, ty = 0) {
      const mat = matrixPool.pop();
      if (mat) {
        mat.a = a;
        mat.b = b;
        mat.c = c;
        mat.d = d;
        mat.tx = tx;
        mat.ty = ty;
        return mat;
      }
      return new Matrix(a, b, c, d, tx, ty);
    }
    static release(mat) {
      if (mat instanceof Matrix && matrixPool.length < 256) {
        mat.a = 1;
        mat.b = 0;
        mat.c = 0;
        mat.d = 1;
        mat.tx = 0;
        mat.ty = 0;
        matrixPool.push(mat);
      }
    }
  }

  const maskedNodes = new Set();
  let maskTickSub;
  function ensureMaskSyncTick() {
    if (maskTickSub || maskedNodes.size === 0 || game.scope.signal.aborted || !game.engine?.clock?.onTick) return;
    maskTickSub = game.engine.clock.onTick(game.scope, () => {
      for (const node of [...maskedNodes]) {
        if (node.isDisposed) {
          maskedNodes.delete(node);
          continue;
        }
        node.syncLegacyMask?.();
      }
      if (maskedNodes.size === 0 && maskTickSub) {
        maskTickSub.dispose();
        maskTickSub = undefined;
      }
    });
  }

  function computeBitmapMaskRect(host, maskValue) {
    const w = maskValue.width;
    const h = maskValue.height;
    if (!(w > 0 && h > 0)) return { x: 0, y: 0, width: 0, height: 0 };
    const corners = [
      [0, 0],
      [w, 0],
      [w, h],
      [0, h]
    ];
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    let r1 = host,
      r2 = maskValue;
    while (r1.parent) r1 = r1.parent;
    while (r2.parent) r2 = r2.parent;
    if (r1 === r2) {
      for (const [cx, cy] of corners) {
        const g = maskValue.localToGlobal(cx, cy);
        const l = host.globalToLocal(g.x, g.y);
        if (l.x < minX) minX = l.x;
        if (l.y < minY) minY = l.y;
        if (l.x > maxX) maxX = l.x;
        if (l.y > maxY) maxY = l.y;
      }
    } else {
      const m = maskValue.matrix;
      for (const [cx, cy] of corners) {
        const px = m.a * cx + m.c * cy + m.tx;
        const py = m.b * cx + m.d * cy + m.ty;
        if (px < minX) minX = px;
        if (py < minY) minY = py;
        if (px > maxX) maxX = px;
        if (py > maxY) maxY = py;
      }
    }
    return {
      x: Number.isFinite(minX) ? minX : 0,
      y: Number.isFinite(minY) ? minY : 0,
      width: Math.max(0, Number.isFinite(maxX - minX) ? maxX - minX : 0),
      height: Math.max(0, Number.isFinite(maxY - minY) ? maxY - minY : 0)
    };
  }

  const withChildren = Base =>
    class extends withEvents(Base) {
      #scrollRect = null;
      #bitmapMask = null;
      #maskHidden = false;
      #ownMaskBitmap = null;
      #maskFallbackClip = false;
      #maskSerial = 0;
      #explicitWidth;
      #explicitHeight;

      // Classic container sizes are layout hints, even before drawing. They never rescale children.
      get width() {
        return this.#explicitWidth ?? this.measureLegacyBounds().width;
      }
      set width(value) {
        this.#explicitWidth = Number.isFinite(value) ? value : undefined;
      }
      get height() {
        return this.#explicitHeight ?? this.measureLegacyBounds().height;
      }
      set height(value) {
        this.#explicitHeight = Number.isFinite(value) ? value : undefined;
      }

      get filters() {
        return classicFilters.read(this);
      }
      set filters(value) {
        classicFilters.apply(this, value);
      }
      get cacheAsBitmap() {
        return bitmapCaches ? bitmapCaches.has(this) : this.renderBoundary === 'isolate';
      }
      set cacheAsBitmap(value) {
        // An explicit isolation boundary would itself disqualify this subtree from the 7.6 cache.
        if (!bitmapCaches) this.renderBoundary = value ? 'isolate' : 'none';
        else if (value) {
          if (!bitmapCaches.has(this)) bitmapCaches.set(this, undefined);
          if (committedEdit(() => stageOf(this))) enterCache(this);
        } else {
          leaveCache(this);
          bitmapCaches.delete(this);
        }
      }
      get scrollRect() {
        return this.#scrollRect;
      }
      set scrollRect(rect) {
        if (rect == null) {
          this.#scrollRect = null;
          if (!this.#maskFallbackClip) this.clipRect = undefined;
          return;
        }
        this.#scrollRect = new Rectangle(rect.x, rect.y, rect.width, rect.height);
        this.clipRect = { x: rect.x, y: rect.y, width: Math.max(0, rect.width), height: Math.max(0, rect.height) };
      }
      get matrix() {
        const xAxis = (this.rotation + this.skewY) * degToRad;
        const yAxis = (this.rotation + this.skewX) * degToRad;
        const cosX = Math.cos(xAxis),
          sinX = Math.sin(xAxis),
          cosY = Math.cos(yAxis),
          sinY = Math.sin(yAxis);
        const a = cosX * this.scaleX,
          b = sinX * this.scaleX,
          c = -sinY * this.scaleY,
          d = cosY * this.scaleY;
        const tx = this.x - a * this.anchorOffsetX - c * this.anchorOffsetY;
        const ty = this.y - b * this.anchorOffsetX - d * this.anchorOffsetY;
        return new Matrix(a, b, c, d, tx, ty);
      }
      set matrix(m) {
        if (!m || typeof m !== 'object') throw new TypeError('Expected an egret.Matrix.');
        const det = m.a * m.d - m.b * m.c;
        const signY = det < 0 ? -1 : 1;
        const scaleX = Math.hypot(m.a, m.b);
        const scaleY = signY * Math.hypot(m.c, m.d);
        const xAxis = scaleX === 0 ? 0 : Math.atan2(m.b, m.a) * radToDeg;
        const yAxis = scaleY === 0 ? 0 : Math.atan2(-m.c * signY, m.d * signY) * radToDeg;
        if (Math.abs(xAxis - yAxis) <= 1e-9) {
          this.rotation = xAxis;
          this.skewX = 0;
          this.skewY = 0;
        } else {
          this.rotation = 0;
          this.skewY = xAxis;
          this.skewX = yAxis;
        }
        this.scaleX = scaleX;
        this.scaleY = scaleY;
        this.x = m.tx + m.a * this.anchorOffsetX + m.c * this.anchorOffsetY;
        this.y = m.ty + m.b * this.anchorOffsetX + m.d * this.anchorOffsetY;
      }
      localToGlobal(localX = 0, localY = 0, resultPoint) {
        const raw = super.localToGlobal(localX, localY);
        if (resultPoint && typeof resultPoint === 'object') {
          resultPoint.x = raw.x;
          resultPoint.y = raw.y;
          return resultPoint;
        }
        return new Point(raw.x, raw.y);
      }
      globalToLocal(globalX = 0, globalY = 0, resultPoint) {
        const raw = super.globalToLocal(globalX, globalY);
        if (resultPoint && typeof resultPoint === 'object') {
          resultPoint.x = raw.x;
          resultPoint.y = raw.y;
          return resultPoint;
        }
        return new Point(raw.x, raw.y);
      }
      measureLegacyBounds(options) {
        return super.getBounds(options);
      }
      getBounds(resultRect, calculateAnchor = true) {
        const isQueryOptions =
          arguments.length === 1 &&
          resultRect !== null &&
          typeof resultRect === 'object' &&
          !('width' in resultRect) &&
          ('maxNodes' in resultRect || 'maxPrimitives' in resultRect);
        const raw = this.measureLegacyBounds(isQueryOptions ? resultRect : undefined);
        const useAnchor = isQueryOptions ? false : Boolean(calculateAnchor);
        const x = raw.x - (useAnchor ? this.anchorOffsetX : 0);
        const y = raw.y - (useAnchor ? this.anchorOffsetY : 0);
        if (!isQueryOptions && resultRect && typeof resultRect === 'object') {
          resultRect.x = x;
          resultRect.y = y;
          resultRect.width = raw.width;
          resultRect.height = raw.height;
          return resultRect;
        }
        return new Rectangle(x, y, raw.width, raw.height);
      }
      getTransformedBounds(targetCoordinateSpace, resultRect) {
        const raw = this.measureLegacyBounds();
        let x = raw.x,
          y = raw.y,
          w = raw.width,
          h = raw.height;
        if (targetCoordinateSpace && targetCoordinateSpace !== this) {
          const corners =
            w === 0 && h === 0
              ? [[x, y]]
              : [
                  [x, y],
                  [x + w, y],
                  [x + w, y + h],
                  [x, y + h]
                ];
          let minX = Infinity,
            minY = Infinity,
            maxX = -Infinity,
            maxY = -Infinity;
          for (const [cx, cy] of corners) {
            const g = super.localToGlobal(cx, cy);
            const l =
              typeof targetCoordinateSpace.globalToLocal === 'function'
                ? targetCoordinateSpace.globalToLocal(g.x, g.y)
                : g;
            if (l.x < minX) minX = l.x;
            if (l.y < minY) minY = l.y;
            if (l.x > maxX) maxX = l.x;
            if (l.y > maxY) maxY = l.y;
          }
          x = Number.isFinite(minX) ? minX : 0;
          y = Number.isFinite(minY) ? minY : 0;
          w = Number.isFinite(maxX - minX) ? maxX - minX : 0;
          h = Number.isFinite(maxY - minY) ? maxY - minY : 0;
        }
        if (resultRect && typeof resultRect === 'object') {
          resultRect.x = x;
          resultRect.y = y;
          resultRect.width = w;
          resultRect.height = h;
          return resultRect;
        }
        return new Rectangle(x, y, w, h);
      }
      #clearBitmapMask(disposing = false) {
        this.#maskSerial++;
        maskedNodes.delete(this);
        if (this.#ownMaskBitmap) {
          try {
            this.#ownMaskBitmap.dispose();
          } catch {
            // Engine may already be closing.
          }
          this.#ownMaskBitmap = null;
        }
        if (this.#maskFallbackClip) {
          this.#maskFallbackClip = false;
          if (!disposing && !game.scope.signal.aborted && !this.isDisposed) {
            this.clipRect = this.#scrollRect
              ? {
                  x: this.#scrollRect.x,
                  y: this.#scrollRect.y,
                  width: Math.max(0, this.#scrollRect.width),
                  height: Math.max(0, this.#scrollRect.height)
                }
              : undefined;
          }
        }
        if (
          !disposing &&
          !game.scope.signal.aborted &&
          this.#bitmapMask &&
          this.#maskHidden &&
          !this.#bitmapMask.isDisposed
        ) {
          try {
            this.#bitmapMask.visible = true;
          } catch {
            // Engine may already be closing.
          }
        }
        this.#bitmapMask = null;
        this.#maskHidden = false;
      }
      syncLegacyMask() {
        const maskValue = this.#bitmapMask;
        if (!maskValue || this.isDisposed) return;
        if (maskValue.isDisposed || maskValue.width <= 0 || maskValue.height <= 0) return;
        const rect = computeBitmapMaskRect(this, maskValue);
        if (this.#maskFallbackClip && !this.#ownMaskBitmap) {
          if (!this.#scrollRect) {
            const cur = this.clipRect;
            if (
              !cur ||
              cur.x !== rect.x ||
              cur.y !== rect.y ||
              cur.width !== rect.width ||
              cur.height !== rect.height
            ) {
              this.clipRect = rect;
            }
          }
          return;
        }
        const alphaMask = this.#ownMaskBitmap ?? maskValue.legacyMaskBitmap;
        if (!alphaMask || alphaMask.isDisposed) return;
        const curEffect = this.renderEffect;
        const curRect = curEffect?.maskRect;
        if (
          curEffect?.alphaMask === alphaMask &&
          curRect &&
          curRect.x === rect.x &&
          curRect.y === rect.y &&
          curRect.width === rect.width &&
          curRect.height === rect.height
        ) {
          return;
        }
        const { alphaMask: _a, maskRect: _r, shapeMask: _s, ...others } = curEffect ?? {};
        this.renderEffect = {
          ...others,
          alphaMask,
          maskRect: rect
        };
      }
      get mask() {
        return this.#bitmapMask ?? super.mask;
      }
      set mask(value) {
        this.#clearBitmapMask();
        if (value instanceof Bitmap) {
          const inner = value.legacyMaskBitmap;
          const tex = value.texture;
          const entry = tex ? textures.get(tex) : undefined;
          if ((!inner && !entry) || value.width <= 0 || value.height <= 0) {
            if (this.renderEffect?.alphaMask) {
              const { alphaMask: _a, maskRect: _r, ...others } = this.renderEffect;
              const kept = Object.entries(others).some(([k, v]) => k !== 'blurRadius' || v !== 0);
              this.renderEffect = kept ? others : undefined;
            }
            super.mask = null;
            return;
          }
          this.#bitmapMask = value;
          if (value.visible) {
            value.visible = false;
            this.#maskHidden = true;
          }
          const rect = computeBitmapMaskRect(this, value);
          const needsStandalone = Boolean(entry?.sheet || entry?.tiles);
          if (!needsStandalone && inner) {
            const { alphaMask: _a, maskRect: _r, shapeMask: _s, ...others } = this.renderEffect ?? {};
            this.renderEffect = {
              ...others,
              alphaMask: inner,
              maskRect: rect
            };
            this.clipRect = undefined;
          } else {
            const resolved = textureTypes.standaloneLease(entry);
            if (resolved.lease) {
              this.#ownMaskBitmap = new sdk.Bitmap(resolved.lease);
              const { alphaMask: _a, maskRect: _r, shapeMask: _s, ...others } = this.renderEffect ?? {};
              this.renderEffect = {
                ...others,
                alphaMask: this.#ownMaskBitmap,
                maskRect: rect
              };
              this.clipRect = undefined;
            } else {
              if (this.renderEffect?.alphaMask || this.renderEffect?.shapeMask) {
                const { alphaMask: _a, maskRect: _r, shapeMask: _s, ...others } = this.renderEffect;
                const kept = Object.entries(others).some(([k, v]) => k !== 'blurRadius' || v !== 0);
                this.renderEffect = kept ? others : undefined;
              }
              this.#maskFallbackClip = true;
              this.clipRect = rect;
              if (resolved.pending) {
                const serial = this.#maskSerial;
                observe(
                  resolved.pending.then(lease => {
                    if (!lease || this.isDisposed || this.#bitmapMask !== value || this.#maskSerial !== serial) return;
                    this.#ownMaskBitmap = new sdk.Bitmap(lease);
                    this.#maskFallbackClip = false;
                    this.clipRect = this.#scrollRect
                      ? {
                          x: this.#scrollRect.x,
                          y: this.#scrollRect.y,
                          width: Math.max(0, this.#scrollRect.width),
                          height: Math.max(0, this.#scrollRect.height)
                        }
                      : undefined;
                    const { alphaMask: _a, maskRect: _r, shapeMask: _s, ...others } = this.renderEffect ?? {};
                    this.renderEffect = {
                      ...others,
                      alphaMask: this.#ownMaskBitmap,
                      maskRect: computeBitmapMaskRect(this, value)
                    };
                  })
                );
              }
            }
          }
          maskedNodes.add(this);
          ensureMaskSyncTick();
          return;
        }
        if (this.renderEffect?.alphaMask) {
          const { alphaMask: _a, maskRect: _r, ...others } = this.renderEffect;
          const kept = Object.entries(others).some(([k, v]) => k !== 'blurRadius' || v !== 0);
          this.renderEffect = kept ? others : undefined;
        }
        super.mask = value;
      }
      hitTestPoint(x, y, _shapeFlag = false) {
        if (!this.visible || this.isDisposed) return false;
        const local = this.globalToLocal(x, y);
        if (this.clipRect) {
          const c = this.clipRect;
          if (local.x < c.x || local.y < c.y || local.x >= c.x + c.width || local.y >= c.y + c.height) return false;
        }
        const area = this.hitArea ?? this.getBounds(null, false);
        return (
          area.width > 0 &&
          area.height > 0 &&
          local.x >= area.x &&
          local.y >= area.y &&
          local.x <= area.x + area.width &&
          local.y <= area.y + area.height
        );
      }
      contains(child) {
        for (let at = child; at != null; at = at.parent) if (at === this) return true;
        return false;
      }
      get zIndex() {
        return order.depth(this);
      }
      set zIndex(value) {
        order.setDepth(this, value);
      }
      get sortableChildren() {
        return order.enabled(this);
      }
      set sortableChildren(value) {
        order.enable(this, value);
      }
      sortChildren() {
        order.sort(this);
      }
      getChildByName(name) {
        const rows = order.list(this);
        if (rows && typeof name === 'string') return rows.find(node => node.name === name) ?? null;
        return super.getChildByName(name) ?? null;
      }
      getChildAt(index) {
        const child = super.getChildAt(index);
        return order.list(this)?.[index] ?? child;
      }
      getChildIndex(child) {
        if (!child || child.parent !== this) return -1;
        return order.list(this)?.indexOf(child) ?? super.getChildIndex(child);
      }
      setChildIndex(child, index) {
        const at = Number(index) | 0;
        const target = at < 0 || at >= this.numChildren ? this.numChildren - 1 : at;
        order.list(this);
        super.setChildIndex(child, target);
        order.insert(this, child, this, target);
      }
      swapChildren(child1, child2) {
        const i1 = super.getChildIndex(child1);
        const i2 = super.getChildIndex(child2);
        if (i1 === i2) return;
        const [lo, hi, first, second] = i1 < i2 ? [i1, i2, child1, child2] : [i2, i1, child2, child1];
        super.setChildIndex(second, lo);
        super.setChildIndex(first, hi);
        order.swap(this, first, second);
      }
      swapChildrenAt(index1, index2) {
        const c1 = this.getChildAt(index1);
        const c2 = this.getChildAt(index2);
        this.swapChildren(c1, c2);
      }
      dispose() {
        this.#clearBitmapMask(true);
        classicFilters.release(this);
        leaveCache(this);
        bitmapCaches?.delete(this);
        super.dispose();
        frameEvents.untrack(this, LegacyEvent.RENDER);
        frameEvents.untrack(this, LegacyEvent.ENTER_FRAME);
      }
      get parent() {
        return departure?.node === this ? departure.parent : super.parent;
      }
      #insert(child, insert, index) {
        return committedEdit(() => {
          const before = stageOf(child);
          const oldParent = child?.parent;
          const finishReparent = ui?.prepareReparent(child);
          order.list(this);
          if (oldParent && oldParent !== this) order.list(oldParent);
          const inserted = insert();
          order.insert(this, inserted, oldParent, index);
          moveOnStage(inserted, before, oldParent, this, finishReparent);
          return inserted;
        });
      }
      addChild(child) {
        return this.#insert(child, () => super.addChild(child));
      }

      addChildAt(child, index) {
        return this.#insert(child, () => super.addChildAt(child, index), index);
      }

      removeChild(child) {
        return committedEdit(() => {
          const before = stageOf(child);
          order.list(this);
          const removed = super.removeChild(child);
          order.remove(this, removed);
          moveOnStage(removed, before, this, undefined);
          return removed;
        });
      }

      removeChildren() {
        committedEdit(() => {
          const before = stageOf(this);
          const removed = Array.from({ length: this.numChildren }, (_, i) => this.getChildAt(i));
          super.removeChildren();
          order.clear(this);
          for (const child of removed.reverse()) moveOnStage(child, before, this, undefined);
        });
      }

      removeChildAt(index) {
        return this.removeChild(this.getChildAt(index));
      }
    };

  const Container = withChildren(sdk.DisplayObjectContainer);
  class Sprite extends withChildren(sdk.Sprite) {
    constructor(...args) {
      super(...args);
      const ops = [];
      graphicsLogs.set(this, ops);
      installClassicGraphics(
        this.graphics,
        value => textureTypes.leaseOf(value),
        op => {
          if (op.op === 'clear') ops.length = 0;
          else if (ops.length < 4096) ops.push(op);
        }
      );
    }
  }
  const EventDispatcher = withEvents(sdk.EventDispatcher);

  // A repeat fill of a sheet frame samples the frame as a region of its page: a view of the page with the frame's
  // trimmed margins, which the engine repeats with the period of the frame's untrimmed size. Each fill leases a view of
  // its own for as long as it draws it.
  let repeatViews;
  // Egret Engine 7.0 repeats a whole page only and refuses a fill of a part of one. The first refusal turns repeat fills
  // of sheet frames into the stretched picture of earlier versions of the bridge; whole pictures still tile.
  let regionRepeat = true;
  function acquireRepeatView(page, frame) {
    if (repeatViews === undefined) {
      const sources = new Map();
      repeatViews = { type: sdk.createAssetType('legacy-repeat-view', sdk.isTexture), sources, serial: 0 };
      game.engine.assets.register(repeatViews.type, {
        async load(ref) {
          const source = sources.get(ref.id);
          sources.delete(ref.id);
          return sdk.createTextureView(source.image, source.region);
        },
        dispose(value) {
          value.dispose();
        }
      });
    }
    const id = 'view-' + ++repeatViews.serial,
      rotated = frame.rotated === true;
    repeatViews.sources.set(id, {
      image: page.value.imageData,
      region: {
        packed: {
          x: frame.x,
          y: frame.y,
          width: rotated ? frame.height : frame.width,
          height: rotated ? frame.width : frame.height
        },
        logicalWidth: frame.sourceWidth,
        logicalHeight: frame.sourceHeight,
        trimX: frame.offsetX,
        trimY: frame.offsetY,
        quarterTurn: rotated ? 1 : 0
      }
    });
    return game.engine.assets.acquire(sdk.createAssetRef(repeatViews.type, id), { signal: game.scope.signal });
  }

  let pixels;
  const pixelPicker = () => (pixels ??= createLegacyPixelHit(sdk, ports.onDisplayWarning));
  class Bitmap extends Container {
    #texture;
    #stopWatching;
    #sourceEntry;
    #bitmap;
    #panel;
    #panelKey;
    // A repeat fill: the shape it is drawn as, the lease it samples, the entry that lease is for, and the box drawn.
    #tiles;
    #tilesLease;
    #tilesEntry;
    #tilesDrawn;
    #tilesArgs;
    #textureArea;
    #pixelHitTest = false;
    #sheet;
    #paged;
    #width;
    #height;
    #scale9Grid;
    #fillMode = 'scale';
    smoothing = true;

    constructor(texture) {
      super();
      if (texture !== undefined) this.texture = texture;
    }

    get pixelHitTest() {
      return this.#pixelHitTest;
    }
    set pixelHitTest(value) {
      if (this.#pixelHitTest === Boolean(value)) return;
      this.#pixelHitTest = Boolean(value);
      this.#updateHitArea();
    }
    #imageMode() {
      // The panel key records its actual left, top, right and bottom insets after trimming.
      return this.#panelKey ?? (this.#tilesArgs ? 'repeat' : this.#bitmap?.clipRect ? 'clip' : 'scale');
    }
    #updateHitArea() {
      this.setLegacyImageHitArea(
        this.width > 0 && this.height > 0 ? { x: 0, y: 0, width: this.width, height: this.height } : undefined
      );
    }
    setLegacyImageHitArea(area) {
      // Never overwrite a hit area authored by the game. In 7.6 it takes precedence over the pixel binding.
      if (!this.#pixelHitTest) pixels?.clear(this);
      const precise = this.#pixelHitTest && pixelPicker().bind(this, this.#sourceEntry, this.#imageMode());
      if (this.hitArea !== this.#textureArea) return;
      this.hitArea = precise || (this.#pixelHitTest && !this.#sourceEntry) ? undefined : area;
      this.#textureArea = this.hitArea;
    }
    hitTestPoint(x, y, shapeFlag = false) {
      try {
        if (!super.hitTestPoint(x, y)) return false;
        if (!shapeFlag || this.hitArea !== this.#textureArea) return true;
        return pixelPicker().test(this, this.#sourceEntry, this.#imageMode(), this.globalToLocal(x, y));
      } catch (error) {
        if (error?.code === 'COORDINATE_TRANSFORM_SINGULAR') return false;
        throw error;
      }
    }

    get legacyMaskBitmap() {
      return this.#bitmap;
    }
    get scale9Grid() {
      return this.#scale9Grid ?? this.#texture?.scale9Grid;
    }
    set scale9Grid(value) {
      if (value != null && ['x', 'y', 'width', 'height'].some(k => !Number.isFinite(value[k]) || value[k] < 0))
        refuse('LEGACY_WEB_TEXTURE_UNSUPPORTED', 'Invalid nine-slice rectangle.');
      this.#scale9Grid =
        value == null ? undefined : { x: value.x, y: value.y, width: value.width, height: value.height };
      this.#resize();
    }
    get fillMode() {
      return this.#fillMode;
    }
    set fillMode(value) {
      if (!['scale', 'clip', 'repeat'].includes(value))
        refuse('LEGACY_WEB_TEXTURE_UNSUPPORTED', 'Unsupported Bitmap fillMode.');
      this.#fillMode = value;
      this.#resize();
    }

    get width() {
      return this.#width ?? this.#texture?.textureWidth ?? 0;
    }
    set width(value) {
      if (value >= 0 || Number.isNaN(value)) {
        this.#width = Number.isNaN(value) ? undefined : value;
        this.#resize();
      }
    }
    get height() {
      return this.#height ?? this.#texture?.textureHeight ?? 0;
    }
    set height(value) {
      if (value >= 0 || Number.isNaN(value)) {
        this.#height = Number.isNaN(value) ? undefined : value;
        this.#resize();
      }
    }
    #resize() {
      const grid = this.#scale9Grid ?? this.#texture?.scale9Grid;
      if (this.#bitmap && this.#texture?.textureWidth > 0 && this.#texture?.textureHeight > 0) {
        if ((grid || this.#fillMode !== 'scale') && (this.#width !== undefined || this.#height !== undefined)) {
          this.#drawImage(this.width, this.height, grid, this.#fillMode);
        } else {
          this.#panel?.dispose();
          this.#panel = this.#panelKey = undefined;
          if (this.#tiles) this.#tiles.visible = false;
          this.#tilesArgs = undefined;
          this.#bitmap.visible = true;
          if (this.#bitmap.clipRect) this.#bitmap.clipRect = undefined;
          this.#bitmap.scaleX = this.width / this.#texture.textureWidth;
          this.#bitmap.scaleY = this.height / this.#texture.textureHeight;
        }
      }
      this.#updateHitArea();
    }
    get texture() {
      return this.#texture;
    }

    /** Ends the repeat fill: its shape and the lease of the view it sampled. */
    #dropTiles() {
      this.#tiles?.dispose();
      const lease = this.#tilesLease;
      this.#tiles = this.#tilesLease = this.#tilesEntry = this.#tilesDrawn = this.#tilesArgs = undefined;
      // Only a view of a sheet frame is the fill's own; a whole picture's lease belongs to its texture.
      lease?.release();
    }
    /**
     * The lease a repeat fill samples: a whole picture's own, or a view of a sheet frame, leased once for the entry and
     * undefined until it is ready.
     */
    #repeatLease(entry) {
      if (!entry.sheet) return entry;
      if (!regionRepeat) return null;
      if (this.#tilesEntry === entry) return this.#tilesLease;
      this.#dropTiles();
      this.#tilesEntry = entry;
      observe(
        acquireRepeatView(entry.page, entry.frame).then(lease => {
          if (this.#tilesEntry !== entry || this.isDisposed) {
            lease.release();
            return;
          }
          this.#tilesLease = lease;
          if (this.#tilesArgs) this.drawLegacyImage(...this.#tilesArgs);
        })
      );
      return undefined;
    }
    /**
     * Tiles the box with the picture, as Egret's `BitmapFillMode.REPEAT` does: one tile is the picture's untrimmed size
     * from the box's corner, its trimmed margins transparent. False when this picture cannot repeat (one split over
     * several pages), the host replays no repeating sampler (`ports.repeatFill === false`, as the Android player) or
     * the box is too large to place it exactly; the picture is then stretched over the box.
     */
    #drawTiles(width, height, entry) {
      if (entry.tiles || ports.repeatFill === false) return false;
      const lease = this.#repeatLease(entry);
      if (lease === null) {
        this.#dropTiles();
        return false;
      }
      // Drawn again with these when a frame's view is ready.
      this.#tilesArgs = [width, height, undefined, 'repeat'];
      if (lease !== undefined) {
        if (!this.#tiles) {
          this.#tiles = new sdk.Sprite();
          this.#tiles.touchEnabled = false;
          super.addChild(this.#tiles);
        }
        const drawn = this.#tilesDrawn;
        if (drawn?.lease !== lease || drawn.width !== width || drawn.height !== height) {
          const g = this.#tiles.graphics;
          g.clear();
          this.#tilesDrawn = undefined;
          try {
            if (width > 0 && height > 0)
              g.beginBitmapFill(lease, undefined, true).drawRect(0, 0, width, height).endFill();
          } catch (error) {
            const refused = entry.sheet && error?.code === 'GRAPHICS_VALUE_INVALID';
            if (error?.code !== 'GRAPHICS_BUDGET' && !refused) throw error;
            g.clear();
            if (refused) {
              regionRepeat = false;
              this.#dropTiles();
            } else this.#tiles.visible = false;
            return false;
          }
          this.#tilesDrawn = { lease, width, height };
        }
        this.#tiles.visible = true;
      } else if (this.#tiles) this.#tiles.visible = false;
      return true;
    }

    drawLegacyImage(width, height, grid, fillMode) {
      this.#drawImage(width, height, grid, fillMode);
      // EUI can change its grid or fill mode without assigning a new texture or requesting another layout.
      if (this.#pixelHitTest) this.#updateHitArea();
    }

    #drawImage(width, height, grid, fillMode) {
      const bitmap = this.#bitmap;
      if (!bitmap || !this.#texture || !textures.has(this.#texture)) return;
      const entry = textures.get(this.#texture);
      // A nine-slice grid wins over repeat, as in Egret.
      if (!grid && fillMode === 'repeat' && this.#drawTiles(width, height, entry)) {
        this.#panel?.dispose();
        this.#panel = this.#panelKey = undefined;
        bitmap.clipRect = undefined;
        bitmap.visible = false;
        return;
      }
      if (this.#tiles) this.#tiles.visible = false;
      this.#tilesArgs = undefined;
      const { textureWidth, textureHeight } = this.#texture;
      const frame = entry.frame;
      const sourceWidth = frame?.width ?? textureWidth;
      const sourceHeight = frame?.height ?? textureHeight;
      const offsetX = frame?.offsetX ?? 0;
      const offsetY = frame?.offsetY ?? 0;
      const targetWidth = width - (textureWidth - sourceWidth);
      const targetHeight = height - (textureHeight - sourceHeight);
      if (grid && entry.tiles)
        refuse('LEGACY_WEB_TEXTURE_UNSUPPORTED', 'Nine-slice scaling of a repaged atlas is unsupported.');
      if (grid && !frame?.rotated) {
        const left = Math.min(sourceWidth - 1, grid.x - offsetX);
        const top = Math.min(sourceHeight - 1, grid.y - offsetY);
        const right = sourceWidth - left - (grid.width || 1);
        const bottom = sourceHeight - top - (grid.height || 1);
        if (Math.min(left, top, right, bottom) < 0)
          refuse('LEGACY_WEB_TEXTURE_UNSUPPORTED', 'The nine-slice center must be inside the stored image.');
        if (targetWidth > 0 && targetHeight > 0 && left + right <= targetWidth && top + bottom <= targetHeight) {
          const key = [left, top, right, bottom].join(',');
          if (key !== this.#panelKey) {
            this.#panel?.dispose();
            this.#panel = undefined;
            this.#panelKey = key;
          }
          const insets = { left, top, right, bottom };
          if (!frame) {
            if (!this.#panel) this.#panel = new sdk.NineSliceBitmap(entry, { width, height, insets });
            else if (this.#panel.targetWidth !== width || this.#panel.targetHeight !== height)
              this.#panel.resize(width, height);
          } else if (!this.#panel || this.#panel.width !== targetWidth || this.#panel.height !== targetHeight) {
            const source = sdk.createNineSliceGeometry2D({
              sourceWidth,
              sourceHeight,
              targetWidth,
              targetHeight,
              insets
            });
            const geometry = sdk.createTexturedGeometry2D({
              positions: Float64Array.from(source.positions),
              uvs: Float64Array.from(source.uvs, (v, i) =>
                i % 2
                  ? (frame.y + v * sourceHeight) / entry.page.value.height
                  : (frame.x + v * sourceWidth) / entry.page.value.width
              ),
              lightColors: Float64Array.from(source.lightColors),
              indices: Uint16Array.from(source.indices)
            });
            if (this.#panel) this.#panel.setContent(entry.page, geometry);
            else this.#panel = new sdk.Mesh2D(entry.page, geometry);
          }
          if (!this.#panel.parent) {
            this.#panel.touchEnabled = false;
            this.#panel.x = offsetX;
            this.#panel.y = offsetY;
            super.addChild(this.#panel);
          }
          bitmap.visible = false;
          return;
        }
      }
      this.#panel?.dispose();
      this.#panel = this.#panelKey = undefined;
      bitmap.visible = true;
      const clip = !grid && fillMode === 'clip';
      if (clip) {
        bitmap.scaleX = bitmap.scaleY = 1;
        const w = Math.min(width, textureWidth),
          h = Math.min(height, textureHeight);
        if (w === 0 || h === 0) bitmap.visible = false;
        else if (bitmap.clipRect?.width !== w || bitmap.clipRect?.height !== h)
          bitmap.clipRect = { x: 0, y: 0, width: w, height: h };
      } else {
        bitmap.clipRect = undefined;
        bitmap.scaleX = width / textureWidth;
        bitmap.scaleY = height / textureHeight;
      }
    }

    set texture(value) {
      const lease = value == null ? undefined : textures.get(value);
      if (value != null && lease === undefined && !textureTypes.has(value))
        refuse('LEGACY_WEB_TEXTURE_UNSUPPORTED', 'Bitmap needs an image acquired by the admitted RES configuration.');
      if (value !== this.#texture) {
        this.#stopWatching?.();
        this.#stopWatching = textureTypes.watch(value, () => {
          if (!this.isDisposed) this.texture = value;
        });
      }
      if (value !== this.#texture || lease !== this.#sourceEntry) {
        this.#panel?.dispose();
        this.#panel = this.#panelKey = undefined;
        this.#dropTiles();
      }
      if (this.#sheet || lease?.sheet || this.#paged || lease?.tiles || !lease) {
        if (this.#bitmap) this.#bitmap.dispose();
        this.#bitmap = undefined;
      }
      if (this.#bitmap === undefined && lease !== undefined) {
        if (lease.tiles) {
          const composite = createPagedBitmap(sdk, lease);
          composite.apply({ x: 0, y: 0, width: lease.width, height: lease.height });
          this.#bitmap = composite.display;
        } else this.#bitmap = lease.sheet ? lease.sheet.createBitmap(lease.name) : new sdk.Bitmap(lease);
        this.#bitmap.touchEnabled = false;
        super.addChild(this.#bitmap);
      } else if (this.#bitmap !== undefined) this.#bitmap.textureLease = lease;
      this.#sheet = lease?.sheet;
      this.#paged = Boolean(lease?.tiles);
      this.#texture = value;
      this.#sourceEntry = lease;
      this.#resize();
    }
    dispose() {
      pixels?.clear(this);
      this.#stopWatching?.();
      this.#dropTiles();
      super.dispose();
    }
  }

  class TextField extends Container {
    static default_fontFamily = 'Arial';
    #editing = false;
    #type = 'dynamic';
    #autoHitArea;
    #labelShift = 0;
    #password = false;
    #rawText = '';
    inputType = TextFieldInputType.TEXT;
    maxChars = 0;
    restrict = null;
    multiline = false;
    wordWrap = false;
    background = false;
    backgroundColor = 0xffffff;
    border = false;
    borderColor = 0x000000;

    get displayAsPassword() {
      return this.#password;
    }
    set displayAsPassword(value) {
      const next = Boolean(value);
      if (this.#password === next) return;
      this.#password = next;
      this.#syncDisplayedText();
    }
    get type() {
      return this.#type;
    }
    set type(value) {
      if (!Object.values(TextFieldType).includes(value)) throw new TypeError('Invalid text field type');
      if (value === this.#type) return;
      this.#type = value;
      if (value === 'input') {
        this.touchEnabled = true;
        this.addEventListener(tap, this.setFocus, this);
      } else {
        this.removeEventListener(tap, this.setFocus, this);
        editor.detach(this);
      }
      if (this.#label && ports.measureBaselineShift) this.onLegacyTextReady?.();
      this.updateLegacyInputArea();
    }
    updateLegacyInputArea() {
      if (this.isDisposed || game.scope.signal.aborted) return;
      if (this.hitArea !== undefined && this.hitArea !== this.#autoHitArea) return;
      if (this.#type === 'input') {
        this.hitArea = { x: 0, y: 0, width: this.width || 100, height: this.height || 30 };
        this.#autoHitArea = this.hitArea;
        return;
      }
      if (this.#drawnFlow) {
        const w = Math.max(this.#width ?? 0, this.#drawnFlow.width);
        const h = Math.max(this.#height ?? 0, this.#drawnFlow.height);
        this.hitArea = w > 0 && h > 0 ? { x: 0, y: 0, width: w, height: h } : undefined;
        this.#autoHitArea = this.hitArea;
        return;
      }
      if (this.#label) {
        const display = this.#label.display;
        const b = display.getBounds();
        const lx = display.x + b.x;
        // Moving the painted glyphs must not move the field's interactive box.
        const ly = display.y - this.#labelShift + b.y;
        const minX = this.#width !== undefined ? Math.min(0, lx) : lx;
        const minY = this.#height !== undefined ? Math.min(0, ly) : ly;
        const maxX = Math.max(this.#width ?? 0, lx + b.width);
        const maxY = Math.max(this.#height ?? 0, ly + b.height);
        const w = maxX - minX;
        const h = maxY - minY;
        this.hitArea = w > 0 && h > 0 ? { x: minX, y: minY, width: w, height: h } : undefined;
        this.#autoHitArea = this.hitArea;
        return;
      }
      if (this.#width > 0 && this.#height > 0) {
        this.hitArea = { x: 0, y: 0, width: this.#width, height: this.#height };
        this.#autoHitArea = this.hitArea;
        return;
      }
      if (this.#rawText) {
        let w = 0,
          h = 0;
        if (typeof ports.measureLine === 'function' && !this.background && !this.border && !this.#password) {
          try {
            const plan = this.#atlasLayout();
            w = plan.width;
            h = plan.height;
          } catch {
            // Fall through to approximate bounds prior to async label creation.
          }
        }
        if (!(w > 0 && h > 0)) {
          w = Math.max(this.#width ?? 0, Math.ceil([...this.#rawText].length * this.#style.fontSize * 0.6));
          h = Math.max(this.#height ?? 0, this.#style.fontSize);
        }
        this.hitArea = w > 0 && h > 0 ? { x: 0, y: 0, width: w, height: h } : undefined;
        this.#autoHitArea = this.hitArea;
        return;
      }
      this.hitArea = undefined;
      this.#autoHitArea = undefined;
    }
    setFocus() {
      editor.focus(this);
    }
    setLegacyEditing(value) {
      this.#editing = value;
      if (value) this.#leave();
      else if (!this.isDisposed && stageOf(this)) this.#enter();
    }
    #label;
    #owner;
    #rasterActive = true;
    #flow;
    #listensForLinks = false;
    #drawnFlow;
    #flowOptions;
    #flowOwner;
    #revision = 0;
    #width;
    #height;
    #textAlign = 'left';

    get width() {
      return this.#width ?? super.width;
    }
    set width(value) {
      const next = this.#dimension(value);
      if (this.#width === next) return;
      this.#width = next;
      this.updateLegacyInputArea();
      if (this.#flow) this.#refreshFlow();
      else this.#positionLabel();
    }
    get height() {
      return this.#height ?? super.height;
    }
    get textWidth() {
      return this.#drawnFlow?.width ?? this.#label?.display?.getBounds().width ?? 0;
    }
    get textHeight() {
      return this.#drawnFlow?.height ?? this.#label?.display?.getBounds().height ?? 0;
    }
    get legacyRasterBoxHeight() {
      return this.#height;
    }
    set height(value) {
      const next = this.#dimension(value);
      if (this.#height === next) return;
      this.#height = next;
      this.updateLegacyInputArea();
      if (this.#flow) this.#refreshFlow();
    }
    #dimension(value) {
      if (Number.isNaN(value)) return undefined;
      if (!Number.isFinite(value) || value < 0) throw new RangeError('Invalid legacy text box size');
      return value;
    }
    get textAlign() {
      return this.#textAlign;
    }
    set textAlign(value) {
      if (!['left', 'center', 'right'].includes(value))
        refuse('LEGACY_WEB_TEXT_UNSUPPORTED', 'Unsupported text alignment');
      if (this.#textAlign === value) return;
      this.#textAlign = value;
      if (this.#flow) this.#refreshFlow();
      else this.#positionLabel();
    }
    #positionLabel() {
      if (!this.#label) return;
      const display = this.#label.display;
      const bounds = display.getBounds();
      const remaining = this.#width === undefined ? 0 : this.#width - bounds.width;
      display.x =
        (this.#textAlign === 'center' ? remaining / 2 : this.#textAlign === 'right' ? remaining : 0) - bounds.x;
      if (ports.measureBaselineShift) {
        this.#labelShift = ports.measureBaselineShift(this) ?? 0;
        display.y = this.#labelShift;
      }
      this.updateLegacyInputArea();
    }
    onLegacyTextReady() {
      this.#positionLabel();
    }
    #style = {
      text: '',
      fontSize: 30,
      color: 0xffffff,
      fontFamily: TextField.default_fontFamily,
      fontWeight: 400,
      italic: false,
      strokeWidth: 0,
      strokeColor: 0
    };

    constructor() {
      super();
      atlasFields.set(this, () => this.#atlasLayout());
      labels.set(this, {
        enter: () => this.#enter(),
        leave: () => {
          editor.detach(this);
          this.#leave();
        }
      });
    }

    #atlasLayout() {
      if (this.#type === 'input' || this.background || this.border || this.#password || this.scrollV > 1)
        refuse(
          'LEGACY_TEXT_ATLAS_UNSUPPORTED',
          'An atlas accepts static text without password masking, scrolling, background or border.'
        );
      return layoutTextFlow(
        this.#flow ?? [{ text: this.#style.text }],
        this.#style,
        {
          width: this.#width,
          height: this.#height,
          align: this.#textAlign,
          verticalAlign: this.verticalAlign,
          lineSpacing: this.lineSpacing,
          ...this.#flowOptions
        },
        ports
      );
    }
    measureLegacyBounds(options) {
      if (
        options === undefined &&
        this.#type !== 'input' &&
        this.#style.text &&
        !this.#label &&
        !this.#flowOwner &&
        !stageOf(this) &&
        typeof ports.measureLine === 'function' &&
        !this.isDisposed
      ) {
        const plan = this.#atlasLayout();
        return { x: 0, y: 0, width: plan.width, height: plan.height };
      }
      return super.measureLegacyBounds(options);
    }
    #listenForLinks(enabled) {
      if (enabled === this.#listensForLinks) return;
      this.#listensForLinks = enabled;
      if (enabled) this.addEventListener(tap, this.#activateLink, this);
      else this.removeEventListener(tap, this.#activateLink, this);
    }

    #activateLink(event) {
      const plan = this.#drawnFlow;
      if (!plan || !this.touchEnabled) return;
      const { x, y } = this.globalToLocal(event.stageX, event.stageY);
      if (x < 0 || y < 0 || x >= plan.width || y >= plan.height) return;
      const hit = plan.fragments.find(
        part => x >= part.x && x < part.x + part.width && y >= part.lineTop && y < part.lineTop + part.lineHeight
      );
      if (hit?.href) TextEvent.dispatchTextEvent(this, TextEvent.LINK, hit.href.slice('event:'.length));
    }

    get hasLegacyTextFlow() {
      return this.#flow !== undefined;
    }

    setLegacyFlowBox(width, height, align, verticalAlign, lineSpacing) {
      const next = { width, height, align, verticalAlign, lineSpacing };
      if (JSON.stringify(this.#flowOptions) === JSON.stringify(next)) return;
      this.#flowOptions = next;
      if (this.#flow) this.#refreshFlow();
    }

    #refreshFlow() {
      if (!this.#flow || !this.#owner) return;
      const owner = this.#owner;
      const revision = ++this.#revision;
      this.#drawnFlow = undefined;
      this.#flowOwner?.dispose();
      this.#flowOwner = undefined;
      observe(
        Promise.resolve().then(async () => {
          if (this.#owner !== owner || revision !== this.#revision) return;
          const scope = game.engine.createScope();
          this.#flowOwner = scope;
          try {
            const plan = layoutTextFlow(
              this.#flow,
              this.#style,
              {
                width: this.#width,
                height: this.#height,
                align: this.#textAlign,
                ...this.#flowOptions
              },
              ports
            );
            const display = scope.use(new sdk.Sprite());
            display.touchEnabled = false;
            display.touchChildren = false;
            if (
              this.#flowOptions?.width !== undefined ||
              this.#flowOptions?.height !== undefined ||
              this.#width !== undefined ||
              this.#height !== undefined
            )
              display.clipRect = { x: 0, y: 0, width: plan.width, height: plan.height };
            for (const part of plan.fragments) {
              if (this.#flowOwner !== scope) return;
              const label = await game.createLabel({ ...part.style, text: part.text, scope });
              if (this.#flowOwner !== scope) {
                label.dispose();
                return;
              }
              label.set({ ...part.style, text: part.text });
              await label.ready;
              if (this.#flowOwner !== scope) return;
              label.display.x = part.x;
              label.display.y = part.y;
              display.addChild(label.display);
              if (part.underline && part.width > 0)
                display.graphics
                  .beginFill(part.style.color)
                  .drawRect(part.x, part.y + part.style.fontSize - 1, part.width, 1)
                  .endFill();
            }
            if (this.#flowOwner === scope) {
              this.addChildAt(display, 0);
              this.#drawnFlow = plan;
              this.updateLegacyInputArea();
            }
          } catch (error) {
            if (this.#flowOwner !== scope) return;
            this.#flowOwner = undefined;
            scope.dispose();
            throw error;
          }
        })
      );
    }

    get textFlow() {
      return this.#flow ? captureTextFlow(this.#flow) : [{ text: this.#rawText }];
    }

    set textFlow(rows) {
      const captured = captureTextFlow(rows);
      this.#leave();
      this.#flow = captured;
      this.#listenForLinks(captured.some(row => row.style?.href !== undefined));
      this.#rawText = captured.map(row => row.text).join('');
      this.#style.text = this.#rawText;
      this.updateLegacyInputArea();
      if (stageOf(this)) this.#enter();
    }

    #enter() {
      if (this.#editing || !this.#rasterActive || this.#owner !== undefined || game.scope.signal.aborted) return;
      const owner = game.engine.createScope();
      this.#owner = owner;
      if (this.#flow) {
        this.#refreshFlow();
        return;
      }
      observe(
        Promise.resolve().then(async () => {
          if (this.#owner !== owner) return;
          try {
            const label = await game.createLabel({ ...this.#style, scope: owner });
            if (this.#owner !== owner) {
              label.dispose();
              return;
            }
            label.display.touchEnabled = false;
            this.#label = label;
            this.addChildAt(label.display, 0);
            label.set(this.#style);
            await label.ready;
            if (this.#owner === owner) this.onLegacyTextReady?.();
          } catch (error) {
            if (this.#owner !== owner) return;
            this.#leave();
            throw error;
          }
        })
      );
    }

    #leave(clearHitArea = true) {
      const owner = this.#owner;
      this.#owner = undefined;
      this.#revision++;
      this.#drawnFlow = undefined;
      this.#flowOwner?.dispose();
      this.#flowOwner = undefined;
      this.#label = undefined;
      this.#labelShift = 0;
      owner?.dispose();
      if (clearHitArea && !this.isDisposed) this.updateLegacyInputArea();
    }

    setLegacyRasterActive(active) {
      if (this.#rasterActive === active || this.isDisposed) return;
      this.#rasterActive = active;
      if (!active) this.#leave();
      else if (stageOf(this)) this.#enter();
    }

    get legacyTextDisplay() {
      return this.#label?.display;
    }

    dispose() {
      editor.detach(this);
      this.#leave(false);
      super.dispose();
    }

    #change(key, value) {
      this.#style[key] = value;
      if (this.#flow) {
        this.#refreshFlow();
        return;
      }
      if (this.#label === undefined) return;
      const label = this.#label;
      label.set({ [key]: value });
      observe(
        label.ready.then(
          () => {
            if (this.#label === label) this.onLegacyTextReady?.();
          },
          error => {
            if (this.#label === label) throw error;
          }
        )
      );
    }

    #syncDisplayedText() {
      const shown =
        this.#password || this.inputType === 'password' ? '\u2022'.repeat([...this.#rawText].length) : this.#rawText;
      this.#change('text', shown);
    }

    get text() {
      return this.#rawText;
    }

    set text(value) {
      this.#rawText = String(value);
      if (this.#flow) {
        this.#leave();
        this.#flow = undefined;
        this.#listenForLinks(false);
        this.#style.text =
          this.#password || this.inputType === 'password' ? '\u2022'.repeat([...this.#rawText].length) : this.#rawText;
        this.updateLegacyInputArea();
        if (stageOf(this)) this.#enter();
      } else {
        this.#syncDisplayedText();
        this.updateLegacyInputArea();
      }
    }

    get size() {
      return this.#style.fontSize;
    }

    set size(value) {
      this.#change('fontSize', value);
    }

    get textColor() {
      return this.#style.color;
    }

    set textColor(value) {
      this.#change('color', value);
    }

    get stroke() {
      return this.#style.strokeWidth;
    }

    set stroke(value) {
      if (!Number.isFinite(value) || value < 0 || value > 512) throw new RangeError('Invalid text outline radius');
      this.#change('strokeWidth', value);
    }

    get strokeColor() {
      return this.#style.strokeColor;
    }

    set strokeColor(value) {
      if (!Number.isInteger(value) || value < 0 || value > 0xffffff) throw new RangeError('Invalid text outline color');
      this.#change('strokeColor', value);
    }

    get fontFamily() {
      return this.#style.fontFamily;
    }

    set fontFamily(value) {
      this.#change('fontFamily', value);
    }

    get bold() {
      return this.#style.fontWeight === 700;
    }

    set bold(value) {
      this.#change('fontWeight', value ? 700 : 400);
    }

    get italic() {
      return this.#style.italic;
    }

    set italic(value) {
      this.#change('italic', value);
    }
  }

  // The host may pin an orientation. Otherwise retain the player's requested policy.
  const orientationPolicy = ports.environment?.orientation === undefined ? options : ports.environment;
  const stageWidth = () => game.screen?.width ?? options.width;
  const stageHeight = () => game.screen?.height ?? options.height;
  let frameRateValue = options.frameRate ?? 60;
  class Stage extends Container {
    invalidate() {
      frameEvents.invalidate();
    }
    // Early templates register adapters on the stage. Both spellings share the game's own registry.
    registerImplementation(name, instance) {
      gameServices.registerImplementation(name, instance);
    }
    getImplementation(name) {
      return gameServices.getImplementation(name);
    }
    get scaleMode() {
      return stagePolicy(game.scope, ports.environment, 'scaleMode');
    }
    set scaleMode(value) {
      stagePolicy(game.scope, ports.environment, 'scaleMode', value);
    }
    get orientation() {
      return stagePolicy(game.scope, orientationPolicy, 'orientation');
    }
    set orientation(value) {
      stagePolicy(game.scope, orientationPolicy, 'orientation', value);
    }
    setContentSize(width, height) {
      if (game.scope.signal.aborted)
        throw Object.assign(new Error('Legacy binding is closed.'), { code: 'LEGACY_BINDINGS_CLOSED' });
      // A classic bootstrap may reassert the design size even when the live screen has a different aspect.
      if (width !== options.width || height !== options.height)
        throw Object.assign(new Error('Recreate the mounted game to change its design size.'), {
          code: 'LEGACY_SCREEN_POLICY_FIXED'
        });
    }
    get stageWidth() {
      return stageWidth();
    }
    get stageHeight() {
      return stageHeight();
    }
    get frameRate() {
      return frameRateValue;
    }
    set frameRate(v) {
      if (Number.isFinite(v) && v > 0 && v <= 240) frameRateValue = v;
    }
    get maxTouches() {
      return 10;
    }
    set maxTouches(_v) {}
  }

  stage = game.scope.use(new Stage());
  stage.touchEnabled = true;
  stage.hitArea = { x: 0, y: 0, width: stageWidth(), height: stageHeight() };
  game.stage.addChild(stage);
  const pointerBegins = new Map();
  const handlePointerRelease = (pointerId, finalTarget, globalX, globalY, isCancel) => {
    const initial = pointerBegins.get(pointerId);
    if (!initial) return;
    pointerBegins.delete(pointerId);
    if (isCancel || initial.isDisposed || stageOf(initial) === null) return;
    const inside = finalTarget === initial || (initial instanceof Container && initial.contains(finalTarget));
    if (!inside && typeof initial.dispatchEvent === 'function') {
      try {
        TouchEvent.dispatchTouchEvent(
          initial,
          TouchEvent.TOUCH_RELEASE_OUTSIDE,
          true,
          false,
          globalX,
          globalY,
          pointerId,
          false
        );
      } catch (error) {
        if (booting) observe(Promise.reject(error));
        else report(error);
      }
    }
  };
  if (game.pointer.events.begin) {
    stage.on(
      game.pointer.events.begin,
      event => {
        game.pointer.releaseCapture(event.payload.session);
        pointerBegins.set(event.payload.session?.pointerId ?? 0, event.target);
      },
      { capture: true }
    );
  }
  const stopObservePointer =
    typeof game.pointer.observe === 'function'
      ? game.pointer.observe(notification => {
          const id = notification.contact?.session?.pointerId ?? 0;
          if (notification.kind === 'begin' && notification.target) {
            pointerBegins.set(id, notification.target);
          } else if (notification.kind === 'cancel') {
            handlePointerRelease(
              id,
              notification.target,
              notification.contact?.globalX ?? 0,
              notification.contact?.globalY ?? 0,
              true
            );
          } else if (notification.kind === 'end') {
            handlePointerRelease(
              id,
              notification.target,
              notification.contact?.globalX ?? 0,
              notification.contact?.globalY ?? 0,
              false
            );
          }
        })
      : undefined;
  if (!stopObservePointer) {
    if (game.pointer.events.end) {
      stage.on(game.pointer.events.end, event => {
        handlePointerRelease(
          event.payload.session?.pointerId ?? 0,
          event.target,
          event.payload.globalX ?? 0,
          event.payload.globalY ?? 0,
          false
        );
      });
    }
    if (game.pointer.events.cancel) {
      stage.on(game.pointer.events.cancel, event => {
        handlePointerRelease(
          event.payload.session?.pointerId ?? 0,
          event.target,
          event.payload.globalX ?? 0,
          event.payload.globalY ?? 0,
          true
        );
      });
    }
  }

  let bones7;
  if (options.bones7) {
    const byName = new Map();
    for (const { skeleton, playback } of options.bones7.bindings) {
      if (playback?.mode !== 'bones7') continue;
      if (!localPath(playback.document) || !localPath(playback.atlas))
        refuse('LEGACY_BONES_UNSUPPORTED', 'Expected project-local Bones assets.');
      byName.set(skeleton, playback);
    }
    bones7 = { byName, rigs: new WeakMap(), compile: options.bones7.compile };
  }
  const RES = resourcesFor(
    sdk,
    game,
    ports.readAsset ?? ports.readJson,
    bones7 ? { ...options.resources, bones7 } : options.resources,
    textures,
    textureTypes,
    bitmapFonts,
    options.sheets ?? [],
    options.moviePages ?? [],
    EventDispatcher,
    LegacyEvent,
    observe,
    listener => gameServices.callLater(listener, undefined),
    ports,
    report
  );
  if (options.theme)
    ui = createLegacyEui({
      sdk,
      Container,
      Bitmap,
      TextField,
      RES,
      bitmapFonts,
      EventDispatcher,
      LegacyEvent,
      game,
      getTweenServices: () => gameServices,
      callLater: callback => gameServices.callLater(callback, undefined),
      measureLine: ports.measureLine,
      measureBaselineShift: ports.measureBaselineShift,
      graphemes: ports.graphemes,
      theme: options.theme,
      stageOf,
      observe,
      padHitArea: options.upgrade?.padHitArea ?? 0,
      events: { complete, creationComplete, change, changing, itemTap, collectionChange, propertyChange },
      stageSize: {
        get width() {
          return stageWidth();
        },
        get height() {
          return stageHeight();
        }
      }
    });
  let lastSize = stageWidth() + 'x' + stageHeight();
  const stopScreen = game.onScreenChange?.(() => {
    const size = stageWidth() + 'x' + stageHeight();
    if (size === lastSize || stage.isDisposed) return;
    lastSize = size;
    stage.hitArea = { x: 0, y: 0, width: stageWidth(), height: stageHeight() };
    ui?.resize();
    try {
      stage.dispatchEventWith(LegacyEvent.RESIZE);
    } catch (error) {
      report(error);
    }
  });
  if (stopScreen) game.scope.signal.addEventListener('abort', stopScreen, { once: true });
  const dragonBones = options.nativeBones
    ? createLegacyBones({
        sdk,
        rigs: bones7?.rigs,
        pixelArt: options.upgrade?.preset === 'pixel-crisp',
        codeFilter: ports.environment?.runtimeType === 'web' && ports.boneCodeFilter === true,
        // Native image draws require region UVs even when the atlas has a transparent border.
        matchesPage:
          ports.environment?.runtimeType === 'web' && ports.bonePageSampling === true
            ? (texture, name) => RES.getRes(name) === texture
            : undefined,
        game,
        Container,
        LegacyEvent,
        getTexture: value => textures.get(value)
      })
    : undefined;
  const particle = options.particles
    ? createLegacyParticles({
        sdk,
        game,
        Container,
        observe,
        resolveLease: value => textureTypes.leaseOf(value) ?? textures.get(value)?.page ?? textures.get(value),
        resolveParticleTexture(value) {
          if (value == null) return { lease: undefined, pending: null, entry: undefined };
          const direct = textureTypes.leaseOf(value);
          if (direct) return { lease: direct, pending: null, entry: direct };
          const entry = textures.get(value);
          if (!entry) return { lease: undefined, pending: null, entry: undefined };
          const resolved = textureTypes.standaloneLease(entry);
          return { lease: resolved.lease, pending: resolved.pending, entry };
        }
      })
    : undefined;

  const tickEntries = [];
  let sharedTickSub;
  const ensureSharedTick = () => {
    if (sharedTickSub || tickEntries.length === 0 || game.scope.signal.aborted) return;
    sharedTickSub = game.engine.clock.onTick(game.scope, tick => {
      const timeStamp = tick.elapsedSeconds * 1000;
      for (const entry of [...tickEntries]) {
        if (!entry.active) continue;
        entry.callback.call(entry.receiver, timeStamp);
      }
      if (tickEntries.length === 0 && sharedTickSub) {
        sharedTickSub.dispose();
        sharedTickSub = undefined;
      }
    });
  };
  const startTick = (callback, receiver) => {
    if (typeof callback !== 'function') throw new TypeError('Expected a tick callback');
    if (tickEntries.some(entry => entry.active && entry.callback === callback && entry.receiver === receiver)) return;
    tickEntries.push({ callback, receiver, active: true });
    ensureSharedTick();
  };
  const stopTick = (callback, receiver) => {
    const index = tickEntries.findIndex(
      entry => entry.active && entry.callback === callback && entry.receiver === receiver
    );
    if (index >= 0) {
      tickEntries[index].active = false;
      tickEntries.splice(index, 1);
    }
    if (tickEntries.length === 0 && sharedTickSub) {
      sharedTickSub.dispose();
      sharedTickSub = undefined;
    }
  };
  const ticker = Object.freeze({
    pause() {
      if (!game.scope.signal.aborted) game.engine.clock.pause();
    },
    resume() {
      if (!game.scope.signal.aborted) game.engine.clock.resume();
    }
  });
  const { lifecycle } = frameEvents;
  const unsubscribeVisibility = ports.onVisibility?.(hidden => frameEvents.setActive(!hidden));
  const leaveStage = () => stage.dispatchEventWith(LegacyEvent.LEAVE_STAGE);
  options.canvas?.addEventListener?.('pointerleave', leaveStage);
  game.scope.signal.addEventListener(
    'abort',
    () => {
      unsubscribeVisibility?.();
      options.canvas?.removeEventListener?.('pointerleave', leaveStage);
      stopObservePointer?.();
      pointerBegins.clear();
      for (const entry of tickEntries) entry.active = false;
      tickEntries.length = 0;
      sharedTickSub?.dispose();
      sharedTickSub = undefined;
      maskTickSub?.dispose();
      maskTickSub = undefined;
      maskedNodes.clear();
    },
    { once: true }
  );

  const gameServices = createLegacyGameServices(
    game,
    name => {
      const registered = ui?.resolveDefinition(name);
      if (registered !== undefined) return registered;
      const parts = name.split('.');
      let current = Object.hasOwn(api, parts[0]) ? api : globalThis;
      for (const part of parts) {
        if (current == null) return undefined;
        current = Object.getOwnPropertyDescriptor(current, part)?.value ?? readProjectMethod(current, part);
      }
      return current;
    },
    ports.now,
    { Event: LegacyEvent, EventDispatcher }
  );
  const transportApi = createLegacyTransport({
    EventDispatcher,
    LegacyEvent,
    signal: game.scope.signal,
    port: ports.transport,
    channel: ports.channel,
    report
  });
  const Sound = createClassicSoundClass(
    EventDispatcher,
    LegacyEvent,
    transportApi.IOErrorEvent,
    ports.loadSound,
    game.scope,
    observe,
    report
  );
  const BitmapText = classicBitmapTextClass(Container, bitmapFonts);
  let api = Object.freeze({
    egret: Object.freeze({
      ...gameServices,
      ...legacyHost(game.scope, stage, ports.environment, identity),
      ...textureTypes.types,
      Sound,
      BitmapFont: bitmapFonts.BitmapFont,
      BitmapText,
      ImageLoader: classicImageLoader(EventDispatcher, game, textureTypes.ownImage, observe, ports.checkImageOrigin),
      ...transportApi,
      DisplayObject: Container,
      DisplayObjectContainer: Container,
      Sprite,
      Shape: Sprite,
      Bitmap,
      TextField,
      HtmlTextParser,
      TextEvent,
      FocusEvent,
      TextFieldType,
      TextFieldInputType,
      ...classicFilters.types,
      ...createLegacyMovieClips({ sdk, game, Container, LegacyEvent, textures }),
      ByteArray,
      Endian,
      Point,
      Rectangle,
      Matrix,
      Event: LegacyEvent,
      EventDispatcher,
      startTick,
      stopTick,
      ticker,
      lifecycle,
      TouchEvent,
      EventPhase,
      HorizontalAlign,
      VerticalAlign,
      BitmapFillMode,
      BlendMode,
      GradientType,
      CapsStyle,
      JointStyle,
      localStorage: projectStorage(ports.storage, options.projectId)
    }),
    RES,
    eui: ui?.eui,
    dragonBones,
    particle
  });
  api = extendProjectBindings(api, game.scope, options.provideBindings);
  api = installProjectMethods(api, game.scope, options.projectMethods);
  return {
    api,
    graphicsLogs,
    async mount(root) {
      if (!(root instanceof Container) && !(root instanceof Sprite)) {
        refuse('LEGACY_WEB_ENTRY_UNSUPPORTED', 'The legacy entry must create a supported display container.');
      }
      try {
        stage.addChild(root);
        for (let index = 0; index < opening.length; index++) await opening[index];
      } finally {
        opening.length = 0;
        booting = false;
      }
    }
  };
}

function browserSurfaceRasterizer(doc, game, graphicsLogs, maxPixels = 4194304) {
  return (display, clip, scale = 1) => {
    if (!doc?.createElement || typeof game.textureFromCanvas !== 'function') return null;
    if (!Number.isFinite(scale) || scale <= 0 || scale > 8) return null;
    const bounds = clip ?? display?.getBounds?.(null, false) ?? { x: 0, y: 0, width: 0, height: 0 };
    const w = Math.ceil((bounds.width || 0) * scale);
    const h = Math.ceil((bounds.height || 0) * scale);
    if (w <= 0 || h <= 0 || w > 4096 || h > 4096 || w * h > maxPixels) return null;
    const canvas = doc.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.scale(scale, scale);
    ctx.translate(-(bounds.x || 0), -(bounds.y || 0));

    const hexColor = (rgb, alpha = 1) => {
      const r = (rgb >> 16) & 255,
        g = (rgb >> 8) & 255,
        b = rgb & 255;
      return `rgba(${r},${g},${b},${alpha})`;
    };

    function drawNode(node, isRoot = false) {
      if (!node || node.isDisposed || (!isRoot && !node.visible) || node.alpha <= 0) return;
      ctx.save();
      if (!isRoot) {
        ctx.translate(node.x || 0, node.y || 0);
        if (node.rotation) ctx.rotate((node.rotation * Math.PI) / 180);
        if (node.scaleX !== 1 || node.scaleY !== 1) ctx.scale(node.scaleX ?? 1, node.scaleY ?? 1);
        if (node.anchorOffsetX || node.anchorOffsetY)
          ctx.translate(-(node.anchorOffsetX || 0), -(node.anchorOffsetY || 0));
      }
      ctx.globalAlpha *= node.alpha ?? 1;
      if (node.clipRect) {
        ctx.beginPath();
        ctx.rect(node.clipRect.x, node.clipRect.y, node.clipRect.width, node.clipRect.height);
        ctx.clip();
      }
      const ops = graphicsLogs.get(node);
      if (ops?.length) {
        let fill = null,
          stroke = null;
        for (const cmd of ops) {
          if (cmd.op === 'beginFill') fill = hexColor(cmd.color, cmd.alpha);
          else if (cmd.op === 'endFill') fill = null;
          else if (cmd.op === 'lineStyle')
            stroke = cmd.thickness > 0 ? { width: cmd.thickness, style: hexColor(cmd.color, cmd.alpha) } : null;
          else if (cmd.op === 'drawRect') {
            if (fill) {
              ctx.fillStyle = fill;
              ctx.fillRect(cmd.x, cmd.y, cmd.w, cmd.h);
            }
            if (stroke) {
              ctx.lineWidth = stroke.width;
              ctx.strokeStyle = stroke.style;
              ctx.strokeRect(cmd.x, cmd.y, cmd.w, cmd.h);
            }
          } else if (cmd.op === 'drawCircle') {
            ctx.beginPath();
            ctx.arc(cmd.x, cmd.y, cmd.r, 0, Math.PI * 2);
            if (fill) {
              ctx.fillStyle = fill;
              ctx.fill();
            }
            if (stroke) {
              ctx.lineWidth = stroke.width;
              ctx.strokeStyle = stroke.style;
              ctx.stroke();
            }
          }
        }
      }
      if (typeof node.text === 'string' && node.text && typeof node.size === 'number') {
        ctx.font = `${node.italic ? 'italic ' : ''}${node.bold ? 'bold ' : ''}${node.size}px ${node.fontFamily || 'Arial'}`;
        ctx.textBaseline = 'top';
        ctx.fillStyle = hexColor(node.textColor ?? 0xffffff, 1);
        ctx.fillText(node.text, 0, 0);
      }
      if (typeof node.numChildren === 'number') {
        for (let i = 0; i < node.numChildren; i++) drawNode(node.getChildAt(i), false);
      }
      ctx.restore();
    }
    drawNode(display, true);
    return canvasSnapshot(canvas, ctx, game);
  };
}

function canvasSnapshot(canvas, ctx, game, cachedPixels) {
  const { width: w, height: h } = canvas;
  return {
    width: w,
    height: h,
    upload: () => game.textureFromCanvas(canvas),
    toDataURL: (type = 'image/png', encoderOptions) => canvas.toDataURL(type, encoderOptions),
    getPixel32(x, y) {
      if (x < 0 || y < 0 || x >= w || y >= h) return [0, 0, 0, 0];
      cachedPixels ??= ctx.getImageData(0, 0, w, h).data;
      const idx = (y * w + x) * 4;
      return [cachedPixels[idx], cachedPixels[idx + 1], cachedPixels[idx + 2], cachedPixels[idx + 3]];
    }
  };
}

function pixelSnapshot(doc, game, width, height, pixels) {
  const canvas = doc.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Cannot export the render texture without a canvas context.');
  const image = context.createImageData(width, height);
  image.data.set(pixels);
  context.putImageData(image, 0, 0);
  return canvasSnapshot(canvas, context, game, pixels);
}

// Reproduce the page composite after transparent draws. An opaque clear would
// add the entire backdrop during additive blending, even under opaque pixels.
function classicBackdrop({ canvas, cssBackground, clearColor, clearAlpha }) {
  if (!cssBackground || clearAlpha !== undefined || !canvas?.style) return;
  const { page, player } = cssBackground;
  const valid = color => Number.isInteger(color) && color >= 0 && color <= 0xffffff;
  if (!valid(clearColor) || (player ?? page) !== clearColor) return;
  if ([page, player].some(color => color !== undefined && !valid(color))) return;
  return signal => {
    function paint(style, color) {
      const previous = style.backgroundColor;
      style.backgroundColor = '#' + color.toString(16).padStart(6, '0');
      const applied = style.backgroundColor; // CSSOM may serialize the hex triplet as rgb().
      signal.addEventListener(
        'abort',
        () => {
          if (style.backgroundColor === applied) style.backgroundColor = previous;
        },
        { once: true }
      );
    }
    // Only the generated full-page player owns the letterbox. An embedded
    // canvas must leave the host document and its siblings alone.
    const body = canvas.ownerDocument?.body;
    if (
      body?.style &&
      canvas.parentElement === body &&
      body.hasAttribute?.('data-egret-migrate-page') &&
      page !== undefined
    ) {
      paint(body.style, page);
      if (player !== undefined) paint(canvas.style, player);
    } else paint(canvas.style, clearColor);
  };
}

const diagnostics = new WeakMap();

/** Rendering warnings and texture samples of a game started by launchLegacyWeb. */
export function renderDiagnosticsOf(game) {
  return diagnostics.get(game)?.snapshot();
}

/** Start the newly generated page on the public Egret browser game. The original runtime is not loaded. */
export async function launchLegacyWeb(sdk, options) {
  if (typeof options.projectId !== 'string' || !/^p_[A-Za-z0-9_-]{1,126}$/.test(options.projectId)) {
    refuse('LEGACY_WEB_PROJECT_INVALID', 'A portable project ID is required.');
  }
  const upgrade = options.upgrade ?? {};
  const backdrop = classicBackdrop(options);
  const record = createRenderDiagnostics({ everyFrame: upgrade.stats });
  const clearAlpha = backdrop ? 0 : options.clearAlpha;
  let prepareOrder;
  const game = await sdk.createBrowserGame({
    canvas: options.canvas,
    ...(options.ktx2 ? { ktx2: options.ktx2 } : {}),
    width: options.width,
    height: options.height,
    fit: options.fit ?? 'contain',
    ...(options.clearColor !== undefined ? { clearColor: options.clearColor } : {}),
    ...(clearAlpha !== undefined ? { clearAlpha } : {}),
    backend: upgrade.backend ?? 'webgl2',
    blendSpace: upgrade.blendSpace ?? 'srgb',
    effects: true,
    hover: options.hover ?? true,
    ...(upgrade.pixelRatio !== undefined ? { pixelRatio: upgrade.pixelRatio } : {}),
    ...(upgrade.wholeScale !== undefined ? { wholeScale: upgrade.wholeScale } : {}),
    ...(upgrade.webgl2Sampling !== undefined ? { webgl2Sampling: upgrade.webgl2Sampling } : {}),
    ...(upgrade.staticLayers !== undefined ? { staticLayers: upgrade.staticLayers } : {}),
    ...(upgrade.textWorkBudgetMs !== undefined ? { textWorkBudgetMs: upgrade.textWorkBudgetMs } : {}),
    ...(upgrade.stats !== undefined ? { stats: upgrade.stats } : {}),
    onError: options.onError,
    onWarning: record.warning,
    beforeRender: () => prepareOrder?.(),
    afterFrame: () => record.frame(game),
    autoStart: false
  });
  try {
    diagnostics.set(game, record);
    backdrop?.(game.scope.signal);
    const doc = options.canvas.ownerDocument,
      view = doc.defaultView;
    const controller = new view.AbortController();
    const cancel = () => controller.abort(game.scope.signal.reason);
    if (game.scope.signal.aborted) cancel();
    else game.scope.signal.addEventListener('abort', cancel, { once: true });
    let measureContext, segmenter;
    let boundGraphicsLogs;
    const { api, mount, graphicsLogs } = createLegacyBindings(sdk, game, options, {
      sharedEffects: true,
      onDisplayWarning: record.warning,
      onBeforeLegacyDraw(callback) {
        prepareOrder = callback;
      },
      boneCodeFilter: true,
      bonePageSampling: true,
      loadSound: browserClassicMusic(view, controller.signal),
      resourceUsage() {
        const labels = game.getLabelStatus();
        return { drawingLabels: labels.drawing, queuedLabels: labels.queued, atlasPages: labels.atlasPages };
      },
      openEditor: browserClassicEditor(sdk, options.canvas, game),
      environment: browserEnvironment(view, game.backend, options.fit ?? 'contain', options.engineVersion),
      checkImageOrigin(url, mode) {
        const destination = new URL(url, doc.baseURI);
        if (!['http:', 'https:'].includes(destination.protocol) || destination.username || destination.password)
          throw new Error('ImageLoader accepts HTTP(S) image URLs without credentials.');
        if (destination.origin !== view.location.origin && mode !== 'anonymous')
          throw new Error('Set ImageLoader.crossOrigin to anonymous for a CORS-enabled image origin.');
      },
      atlasRaster: (width, height, runs) => browserAtlasRaster(doc, game, width, height, runs),
      pixelSurface: (width, height, pixels) => pixelSnapshot(doc, game, width, height, pixels),
      surfaceRaster: (display, clip, scale) =>
        boundGraphicsLogs
          ? browserSurfaceRasterizer(
              doc,
              game,
              boundGraphicsLogs,
              sdk.IMAGE_LIMITS_2D?.maxSourcePixels
            )(display, clip, scale)
          : null,
      parseXml: text => parseXmlDocument(text, doc),
      imageSource(source) {
        const copy = doc.createElement('canvas');
        copy.width = source.naturalWidth ?? source.width;
        copy.height = source.naturalHeight ?? source.height;
        const context = copy.getContext('2d');
        if (!context) throw new Error('Could not capture the legacy image.');
        context.drawImage(source, 0, 0);
        return game.textureFromCanvas(copy);
      },
      async pngBytes({ data, width, height }) {
        const bytes = Uint8Array.from(view.atob(data), c => c.charCodeAt(0));
        const blob = new view.Blob([bytes], { type: 'image/png' });
        const url = view.URL.createObjectURL(blob);
        try {
          const image = new view.Image();
          image.src = url;
          await image.decode();
          if (image.naturalWidth !== width || image.naturalHeight !== height)
            throw new Error('Unexpected decoded PNG dimensions.');
          return await this.imageSource(image);
        } finally {
          view.URL.revokeObjectURL(url);
        }
      },
      transport: view ? browserTransport(view) : undefined,
      channel: options.externalChannel,
      storage: () => options.storage ?? view?.localStorage,
      reportError: view?.reportError?.bind(view),
      async readAsset(item) {
        const response = await view.fetch(item.url, { signal: controller.signal });
        if (!response.ok)
          refuse('LEGACY_WEB_RESOURCE_READ_FAILED', 'Could not load ' + item.name + ' (HTTP ' + response.status + ').');
        if (item.type === 'bin') return response.arrayBuffer();
        if (item.type === 'text') return response.text();
        if (item.type === 'font' && item.url.toLowerCase().endsWith('.fnt')) {
          const text = await response.text();
          const trimmed = text.trimStart();
          if (trimmed.startsWith('{')) return JSON.parse(text);
          return text;
        }
        return response.json();
      },
      // Egret 5 puts the middle baseline halfway down a font-size line. The
      // browser label draws on the alphabetic baseline one font size down.
      measureBaselineShift(field) {
        if (field.type !== 'dynamic' || !field.text || /[\r\n]/.test(field.text)) return undefined;
        measureContext ??= doc.createElement?.('canvas')?.getContext?.('2d');
        if (typeof measureContext?.measureText !== 'function') return undefined;
        const ctx = measureContext;
        ctx.font =
          (field.italic ? 'italic ' : '') + (field.bold ? 'bold ' : '') + field.size + 'px ' + field.fontFamily;
        const previous = ctx.textBaseline;
        try {
          ctx.textBaseline = 'middle';
          const middle = ctx.measureText('Hg');
          let distance;
          if (Number.isFinite(middle.alphabeticBaseline)) distance = -middle.alphabeticBaseline;
          else {
            ctx.textBaseline = 'alphabetic';
            distance = ctx.measureText('Hg').actualBoundingBoxAscent - middle.actualBoundingBoxAscent;
          }
          if (!Number.isFinite(distance)) return undefined;
          // Keep the already rasterized glyphs on their density's pixel grid.
          const metrics = field.legacyTextDisplay?.getStatus?.()?.metrics;
          const density = metrics?.raster?.density ?? 1;
          const baseline = metrics?.lines?.[0]?.baselineY ?? field.size;
          return Math.round((distance + field.size / 2 - baseline) * density) / density;
        } finally {
          ctx.textBaseline = previous;
        }
      },
      measureLine(words, font) {
        measureContext ??= doc.createElement?.('canvas').getContext('2d');
        if (!measureContext) return undefined;
        measureContext.font = font;
        return measureContext.measureText(words).width;
      },
      *graphemes(text) {
        segmenter ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' });
        for (const part of segmenter.segment(text)) yield part.segment;
      },
      onVisibility(listener) {
        // A page can enter the back/forward cache before its document reports that it is hidden.
        let pageHidden = false;
        const sync = () => listener(pageHidden || Boolean(doc.hidden));
        const events = [
          [doc, 'visibilitychange', sync],
          [view, 'blur', () => listener(true)],
          [view, 'focus', sync],
          [
            view,
            'pagehide',
            () => {
              pageHidden = true;
              sync();
            }
          ],
          [
            view,
            'pageshow',
            () => {
              pageHidden = false;
              sync();
            }
          ]
        ];
        for (const [target, name, callback] of events) target.addEventListener?.(name, callback);
        return () => {
          for (const [target, name, callback] of events) target.removeEventListener?.(name, callback);
        };
      }
    });
    boundGraphicsLogs = graphicsLogs;
    await mount(await options.createMain(api));
    if (upgrade.semantics === true && api.eui) {
      const semanticsOverlay = installEuiSemanticsOverlay({
        doc,
        canvas: options.canvas,
        stage: api.egret.MainContext.instance.stage,
        eui: api.eui,
        TouchEvent: api.egret.TouchEvent,
        scope: game.scope
      });
      if (semanticsOverlay) {
        semanticsOverlay.sync();
        api.egret.startTick(() => {
          semanticsOverlay.sync();
          return false;
        }, null);
      }
    }
    game.loop.start();
    return game;
  } catch (cause) {
    try {
      await game.dispose();
    } catch (cleanup) {
      throw new AggregateError([cause, cleanup], 'Legacy game startup and cleanup failed.');
    }
    throw cause;
  }
}
