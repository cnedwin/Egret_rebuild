// SPDX-License-Identifier: Apache-2.0
/**
 * Runs inside the page of a game of Egret 7 that Wing's runtime started, and tells what its stage shows in the same form
 * as `describeStage` does for a classic game. The name of an object and the picture that a part of the interface shows
 * say what it stands for; without them it still has its place, its words and its colour. `keys` are the names of the
 * pictures of the original: one that the code put on the stage by itself is known by them as well.
 */
export function describeGame(keys = []) {
  const controller = window.__wingController,
    game = controller?.runtime?.rawGame;
  if (!game?.canvas || !game.ui) return null;
  let stage = game.ui;
  while (stage.parent) stage = stage.parent;
  const LIMITS = { maxNodes: 65536, maxPrimitives: 262144 },
    round = value => Math.round(value * 100) / 100,
    colour = value => '#' + (value >>> 0).toString(16).padStart(6, '0'),
    entities = new Map((controller.getEntityScreenBoxes?.() ?? []).map(one => [one.id, one])),
    childrenOf = node => Array.from({ length: node.numChildren ?? 0 }, (_, index) => node.getChildAt(index)),
    wordsOf = text =>
      Array.isArray(text)
        ? text.map(run => run.text).join('')
        : ['string', 'number'].includes(typeof text)
          ? String(text)
          : undefined;
  /** The box on the stage around a rectangle of an object: left, top, right, bottom. */
  const cornersOf = (node, { x, y, width, height }) => {
    const corners = [
      [x, y],
      [x + width, y],
      [x, y + height],
      [x + width, y + height]
    ].map(place => node.localToGlobal(...place));
    return [Math.min, Math.max].flatMap(end => ['x', 'y'].map(axis => end(...corners.map(one => one[axis]))));
  };
  const placeOf = ([left, top, right, bottom]) => [left, top, right - left, bottom - top].map(round);

  /**
   * The words of a text, with the box around what is drawn of them. A text that comes letter by letter is all there from
   * the start and hides the rest.
   */
  function drawnWords(node, words) {
    const boxes = [];
    let whole = 0,
      shown = 0;
    for (const piece of childrenOf(node)) {
      const bounds = piece.getBounds(LIMITS),
        { x, width } = bounds,
        clip = piece.clipRect,
        reach = piece.visible === false ? 0 : clip ? Math.max(0, Math.min(width, clip.x + clip.width - x)) : width;
      whole += width;
      shown += reach;
      if (reach > 0) boxes.push(cornersOf(piece, { ...bounds, width: reach }));
    }
    return {
      text: shown < whole ? words.slice(0, Math.round((words.length * shown) / whole)) : words,
      ink: boxes.length
        ? [0, 1]
            .map(i => Math.min(...boxes.map(box => box[i])))
            .concat([2, 3].map(i => Math.max(...boxes.map(box => box[i]))))
        : undefined
    };
  }

  /** The pictures that the interface has loaded. Any part of it leads there. */
  function findPictures(node) {
    const { pictures } = node.ui ?? {};
    if (typeof pictures?.art === 'function') return pictures;
    for (const child of childrenOf(node)) {
      const found = findPictures(child);
      if (found) return found;
    }
    return undefined;
  }
  const pictures = (window.__studyPictures ??= findPictures(stage)),
    pictureNames = new Map(pictures ? keys.map(key => [pictures.art(key), key]).filter(([art]) => art) : []);

  const nodes = (window.__studyNodes = []);
  function describe(node) {
    if (node.visible === false || node.isDisposed || nodes.length >= 6000) return null;
    const told = { class: node.constructor.name.replace(/^_/, ''), n: nodes.push(node) - 1 },
      // What a part of the interface was given to show; words of the engine carry it themselves.
      look = node.look !== null && typeof node.look === 'object' ? node.look : node;
    if (node.name) told.id = node.name;
    const picture = look.picture ?? pictureNames.get(node.textureLease);
    if (typeof picture === 'string') told.picture = picture;
    const slot = entities.get(node.__wingEntityId)?.slotId;
    if (slot) told.slot = slot;
    if (node.alpha !== undefined && node.alpha !== 1) told.alpha = round(node.alpha);
    if (node.blendMode && node.blendMode !== 'normal') told.blend = node.blendMode;
    if (node.touchEnabled && node.hitArea) told.touch = true;
    if (node.clipRect) told.clip = placeOf(cornersOf(node, node.clipRect));
    if (node.rig && typeof node.clip === 'string') told.bones = { clip: node.clip };
    // A part of the interface knows its size, whatever it draws in it.
    const area =
        typeof node.area?.width === 'number'
          ? { x: 0, y: 0, width: node.area.width, height: node.area.height }
          : node.getBounds(LIMITS),
      box = cornersOf(node, area);
    told.at = placeOf(box);
    const children = childrenOf(node)
        .map(child => describe(child))
        .filter(Boolean),
      words = wordsOf(node.text);
    // The words of a button or a field are those of the label in it.
    const saysMore = one => one.text !== undefined || one.children?.some(saysMore);
    if (!words || children.some(saysMore)) {
      if (children.length) told.children = children;
      return told;
    }
    const { text, ink = box } = drawnWords(node, words),
      runs = Array.isArray(node.text) ? node.text : [];
    told.text = text;
    told.ink = placeOf(ink);
    if (typeof look.font === 'string') told.bitmapFont = look.font;
    else
      told.font = {
        size: round(
          (look.size ?? 0) *
            (area.height ? Math.hypot(box[2] - box[0], box[3] - box[1]) / Math.hypot(area.width, area.height) : 1)
        ),
        color: colour(look.color ?? 0xffffff),
        ...(look !== node && { bold: look.bold === true })
      };
    if (runs.length > 1) told.runs = runs.map(({ text: piece, ...style }) => [piece, style]);
    const links = runs.filter(run => run.link !== undefined),
      zones = childrenOf(node).filter(one => one.hitArea);
    if (links.length)
      told.links = zones.map((zone, index) => ({
        text:
          zone.name || (zones.length === links.length ? links[index] : links.length === 1 ? links[0] : { text }).text,
        at: placeOf(cornersOf(zone, zone.hitArea))
      }));
    return told;
  }
  const tree = describe(stage),
    box = game.canvas.getBoundingClientRect(),
    { width, height } = game.screen;
  return { stage: [width, height], view: [box.left, box.top, box.width, box.height], objects: nodes.length, tree };
}

/**
 * Where in the page a finger goes in a game written anew, so that the game hears of the same `place` as the original.
 * Egret 5 is told of whole dots of the page, and makes whole units of the stage of them. Half a unit more in the last
 * frames before a list is let go of would carry it thirty units farther. `frame` is the stage of the original and where
 * it lies in its page, for its height has no fraction.
 */
export function wholeUnits({ place, frame }) {
  const game = window.__wingController?.runtime?.rawGame;
  if (!game?.screen) return place;
  const { left, top, width, height } = game.canvas.getBoundingClientRect(),
    own = { stage: [game.screen.width, game.screen.height], view: [left, top, width, height] },
    { stage, view } = frame ?? own;
  return place.map((at, n) => {
    const unit = Math.round(((Math.floor(at) - view[n]) * stage[n]) / view[n + 2]);
    return own.view[n] + (unit * own.view[n + 2]) / own.stage[n];
  });
}

/**
 * Runs before the scripts of a page and after `controlPage`. An event says when it happened by the clock that the page
 * reads. By the browser's own clock, a press may seem older than the text field that it closes, and a list that is let go
 * of goes on at the speed of this computer.
 */
export function stampEvents() {
  const times = new WeakMap();
  Object.defineProperty(Event.prototype, 'timeStamp', {
    ...Object.getOwnPropertyDescriptor(Event.prototype, 'timeStamp'),
    get() {
      if (!times.has(this)) times.set(this, performance.now());
      return times.get(this);
    }
  });
}

/**
 * Runs before the scripts of a game written anew and after `controlPage`. Its engine asks the graphics device and the
 * decoders for things that end in real time, and leaves frames out while the device is busy. Here a frame begins once all
 * of them have ended: every frame is drawn, and two runs are alike. In the first half second of the game a request takes
 * some frames all the same, or nobody would see its loading screen. Until that screen is there a request takes none: the
 * longer a game starts, the further everything that goes by its clock would be from the original.
 */
export function awaitDevice() {
  const { step, real } = window.__compare,
    open = new Set(),
    turn = new MessageChannel(),
    waiting = [],
    answers = [];
  let frame = 0;
  turn.port1.onmessage = () => waiting.shift()?.();
  const breathe = () => new Promise(resolve => (waiting.push(resolve), turn.port2.postMessage(0)));
  for (const [owner, names] of [
    [window, ['fetch', 'createImageBitmap']],
    [window.Response, ['arrayBuffer', 'blob', 'json', 'text']],
    [window.ReadableStreamDefaultReader, ['read']],
    [window.BaseAudioContext, ['decodeAudioData']],
    [window.FontFaceSet, ['load']],
    [window.SubtleCrypto, ['digest']],
    [window.GPU, ['requestAdapter']],
    [window.GPUAdapter, ['requestDevice']],
    [window.GPUDevice, ['createRenderPipelineAsync', 'createComputePipelineAsync', 'popErrorScope']],
    [window.GPUBuffer, ['mapAsync']],
    [window.GPUQueue, ['onSubmittedWorkDone']]
  ])
    for (const name of names) {
      const target = owner === window ? window : owner?.prototype,
        original = target?.[name];
      if (typeof original !== 'function') continue;
      target[name] = function (...args) {
        const answer = original.apply(this, args),
          end = () => open.delete(answer);
        open.add(answer);
        answer.then(end, end);
        return answer;
      };
    }
  let isSeen = false;
  /** Whether a picture or a text is on the stage of the game. */
  const showsAny = () => {
    let stage = window.__wingController?.runtime?.rawGame?.ui;
    while (stage?.parent) stage = stage.parent;
    const nodes = stage ? [stage] : [];
    while (nodes.length) {
      const node = nodes.pop();
      if (node.visible === false) continue;
      if (node.texture || node.text) return true;
      for (let i = 0; i < (node.numChildren ?? 0); i++) nodes.push(node.getChildAt(i));
    }
    return false;
  };
  const { fetch } = window;
  window.fetch = (...args) => {
    const answer = fetch(...args);
    if (window.__wingController?.runtime?.rawGame?.time > 0.5 || !(isSeen ||= showsAny())) return answer;
    return new Promise((resolve, reject) => answers.push({ at: frame + 6, tell: () => answer.then(resolve, reject) }));
  };
  // WebGL has no promises: a game asks in every frame whether it is done. `finish` returns once it is.
  const gl = window.WebGL2RenderingContext?.prototype;
  if (gl) {
    const { getProgramParameter } = gl,
      COMPLETION_STATUS = 0x91b1;
    gl.clientWaitSync = function () {
      this.finish();
      return this.ALREADY_SIGNALED;
    };
    gl.getProgramParameter = function (program, name) {
      if (name === COMPLETION_STATUS) getProgramParameter.call(this, program, this.LINK_STATUS);
      return getProgramParameter.call(this, program, name);
    };
  }
  // One answer may lead to the next question a moment later, so nothing may be open for some moments in a row.
  const rest = async () => {
    const from = real.performance.now();
    for (let quiet = 0; quiet < 4; quiet = open.size ? 0 : quiet + 1) {
      await breathe();
      // What has not come by now never will.
      if (real.performance.now() - from > 10000) open.clear();
    }
  };
  window.__compare.step = async count => {
    for (let i = 0; i < count; i++) {
      await rest();
      frame++;
      if (answers[0]?.at <= frame) {
        while (answers[0]?.at <= frame) answers.shift().tell();
        await rest();
      }
      const leaves = await step(1);
      if (leaves) {
        await rest();
        return { to: leaves.to, left: count - i - 1 };
      }
    }
    await rest();
    return undefined;
  };
}

/** Turns every random number over, so that a game picks something else than in the run before. */
export function turnChance() {
  const random = Math.random;
  // The numbers go in steps of 2 ** -32, from 0 to just below 1.
  Math.random = () => 1 - 2 ** -32 - random();
}

/**
 * Runs before the scripts of a page and after `controlPage`, and keeps what is behind every sound: the bytes of its file,
 * since a game written anew may give the same sound another name, how loud it is once every gain on its way has had its
 * say, and which press it came after.
 */
export function hearSounds() {
  const { sounds } = window.__compare,
    kept = new Map(),
    notes = [],
    decoded = new WeakMap(),
    blobs = new Map(),
    ways = new WeakMap(),
    goals = new WeakMap();
  let presses = 0,
    pressed = 0;
  for (const type of ['pointerdown', 'pointerup', 'keydown'])
    window.addEventListener(
      type,
      () => {
        if (type === 'pointerdown') presses++;
        pressed = performance.now();
      },
      true
    );

  // Where the nodes of a graph lead, and what their gains are on the way to. A gain that moves says so only later.
  const Node = window.AudioNode?.prototype,
    Param = window.AudioParam?.prototype;
  if (Node) {
    const { connect, disconnect } = Node;
    Node.connect = function (to, ...rest) {
      if (to instanceof AudioNode) ways.set(this, (ways.get(this) ?? new Set()).add(to));
      return connect.call(this, to, ...rest);
    };
    Node.disconnect = function (...args) {
      if (args[0] instanceof AudioNode) ways.get(this)?.delete(args[0]);
      else ways.delete(this);
      return disconnect.apply(this, args);
    };
    for (const name of [
      'setValueAtTime',
      'linearRampToValueAtTime',
      'exponentialRampToValueAtTime',
      'setTargetAtTime'
    ]) {
      const original = Param[name];
      Param[name] = function (value, ...rest) {
        goals.set(this, value);
        return original.call(this, value, ...rest);
      };
    }
    const own = Object.getOwnPropertyDescriptor(Param, 'value');
    Object.defineProperty(Param, 'value', {
      ...own,
      set(value) {
        goals.delete(this);
        own.set.call(this, value);
      }
    });
  }
  const levelOf = (node, depth = 0) => {
    if (depth > 24) return 0;
    if (node === node.context.destination) return 1;
    const next = Math.max(0, ...[...(ways.get(node) ?? [])].map(one => levelOf(one, depth + 1)));
    return next * (node instanceof GainNode ? Math.abs(goals.get(node.gain) ?? node.gain.value) : 1);
  };
  const outOf = new WeakMap(),
    fromElement = window.BaseAudioContext && AudioContext.prototype.createMediaElementSource;
  if (fromElement)
    AudioContext.prototype.createMediaElementSource = function (audio) {
      const node = fromElement.call(this, audio);
      outOf.set(audio, node);
      return node;
    };
  const loudness = source => {
    if (source instanceof AudioNode) return levelOf(source);
    const node = outOf.get(source);
    return source.muted ? 0 : source.volume * (node ? levelOf(node) : 1);
  };

  /** Notes which sound it was whenever the page notes that one began. */
  const watch = (owner, name, keyOf) => {
    const original = owner?.[name];
    if (typeof original !== 'function') return;
    owner[name] = function (...args) {
      const at = sounds.length,
        result = original.apply(this, args);
      if (sounds.length === at) return result;
      const note = (notes[at] = {
        source: this,
        key: keyOf(this),
        press: presses,
        since: performance.now() - pressed,
        on: true
      });
      this.addEventListener('ended', () => (note.on = false), { once: true });
      // A game says how loud a sound is before it plays it or right after.
      queueMicrotask(() => (sounds[at][3] = Math.round(loudness(this) * 100) / 100));
      return result;
    };
  };
  const { createObjectURL } = URL;
  URL.createObjectURL = object => {
    const address = createObjectURL.call(URL, object);
    if (object instanceof Blob) blobs.set(address, object);
    return address;
  };
  watch(window.HTMLAudioElement?.prototype, 'play', audio => {
    const address = audio.currentSrc || audio.src,
      load = async () => (blobs.get(address) ?? (await fetch(address))).arrayBuffer();
    if (!kept.has(address))
      kept.set(
        address,
        load().catch(() => null)
      );
    return address;
  });
  watch(window.AudioBufferSourceNode?.prototype, 'start', node => decoded.get(node.buffer));
  const stop = window.AudioBufferSourceNode?.prototype.stop;
  if (stop)
    AudioBufferSourceNode.prototype.stop = function (...args) {
      for (const note of notes) if (note?.source === this) note.on = false;
      return stop.apply(this, args);
    };
  const decode = window.BaseAudioContext?.prototype.decodeAudioData;
  if (decode)
    BaseAudioContext.prototype.decodeAudioData = function (data, done, failed) {
      const bytes = data.slice(0),
        key = `decoded ${kept.size}`;
      kept.set(key, bytes);
      const keep = buffer => {
        decoded.set(buffer, key);
        done?.(buffer);
      };
      return decode.call(this, data, keep, failed);
    };
  window.__heard = { kept, notes, prints: new Map(), told: 0, decode, loudness, presses: () => presses };
}

/**
 * What a page played since it was asked last, and which sounds are on now, by their numbers since the page was loaded.
 * Each sound comes with the hash of the file behind it. One that is not in `known` also comes with its length and how
 * loud it is from moment to moment, by which `printsOf` finds it in another file.
 */
export async function playedSounds(known) {
  const { kept, notes, prints, decode, loudness } = window.__heard,
    { sounds } = window.__compare,
    from = window.__heard.told;
  window.__heard.told = sounds.length;
  const printOf = async (key, buffer) => {
    const bytes = await kept.get(key);
    // A game may also make a sound out of numbers.
    if (!bytes) return known && buffer ? window.__printSound(buffer) : {};
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
      sha256 = Array.from(digest, one => one.toString(16).padStart(2, '0')).join('');
    return { sha256, ...(known && !known.includes(sha256) && (await window.__printSound(bytes, decode))) };
  };
  const told = [];
  for (let index = from; index < sounds.length; index++) {
    const { key: file, press, since, source } = notes[index] ?? {},
      key = file ?? source?.buffer;
    if (key && !prints.has(key)) prints.set(key, printOf(key, source.buffer));
    const [at, name, loop, volume] = sounds[index],
      seconds = source?.buffer?.duration ?? source?.duration;
    told.push({
      index,
      at,
      name,
      loop,
      volume,
      press,
      since: Math.round(since ?? 0),
      seconds: Number.isFinite(seconds) ? seconds : null,
      ...(await prints.get(key))
    });
  }
  const on = notes.flatMap((note, index) => {
    if (!note?.on || note.source.paused) return [];
    return [{ index, volume: Math.round(loudness(note.source) * 100) / 100 }];
  });
  return { sounds: told, on };
}

/**
 * Gives a page `__printSound`: how long a sound is, and for every eightieth of a second of its first minute how loud it is
 * and how loud what is high in it. The same sound has the same print in another file format and at another volume.
 */
export function printSounds() {
  const RATE = 16000;
  window.__printSound = async (sound, decode = BaseAudioContext.prototype.decodeAudioData) => {
    const buffer =
      sound instanceof AudioBuffer
        ? sound
        : await decode.call(new OfflineAudioContext(1, 1, RATE), sound.slice(0)).catch(() => null);
    if (!buffer) return {};
    const { length, sampleRate, duration, numberOfChannels } = buffer,
      channels = Array.from({ length: numberOfChannels }, (_, index) => buffer.getChannelData(index)),
      window = Math.round(sampleRate / 80),
      step = Math.max(1, Math.round(sampleRate / RATE)),
      loud = [],
      high = [];
    for (let at = 0; at < Math.min(length, sampleRate * 60); at += window) {
      const end = Math.min(at + window, length);
      let all = 0,
        fast = 0;
      for (const samples of channels)
        for (let i = at; i < end; i++) {
          all += samples[i] ** 2;
          fast += (samples[i] - (samples[i - step] ?? 0)) ** 2;
        }
      for (const [list, sum] of [
        [loud, all],
        [high, fast]
      ])
        list.push(Math.round(Math.sqrt(sum / (end - at) / channels.length) * 1e5) / 1e5);
    }
    return { seconds: duration, loud, high };
  };
}

/** The prints of sound files that lie beside a page, by their addresses. */
export async function printsOf(addresses) {
  const prints = {};
  for (const address of addresses) {
    const answer = await fetch(address);
    if (answer.ok) prints[address] = await window.__printSound(await answer.arrayBuffer());
  }
  return prints;
}

/** Keeps why the engine did not draw a frame of the new game. It tells that to whoever has set `__egretAgent`. */
export function hearRefusals() {
  const why = (window.__refusals = new Set());
  window.__egretAgent = {
    ...window.__egretAgent,
    warning({ code, cause }) {
      if (!/^FRAME_\w+_(?:BUDGET|EXCEEDED)$/.test(code)) return;
      let from = cause;
      while (from && !from.details) from = from.cause;
      why.add(from?.details?.reason ?? code);
    }
  };
}

/** Whether a game of Wing's runtime has set itself up and takes steps. */
export function gameState() {
  const controller = window.__wingController,
    game = controller?.runtime?.rawGame;
  if (window.__stageBootError) return { failed: String(window.__stageBootError?.message ?? window.__stageBootError) };
  const width = game?.canvas?.getBoundingClientRect().width ?? 0;
  return {
    // How many pixels the game draws along a line for each one that the screen has there.
    fineness: width > 0 ? game.canvas.width / (width * devicePixelRatio) : null,
    made: Boolean(game),
    ready: Boolean(game && controller.runtime.latestState !== undefined && game.time > 0),
    backend: game?.browser?.backend ?? null,
    // Frames that held more than the engine draws, and what they held too much of.
    undrawn: game?.browser?.getFrameUsage?.().refusedFrames ?? 0,
    refusals: [...(window.__refusals ?? [])],
    errors: controller?.runtime?.errors?.map(String) ?? []
  };
}

/**
 * What would take a press at a place instead of the object that was asked for, or nothing. An object that hears nothing
 * itself passes a press on to the nearest one around it that does. In Egret 7 each part of a button may hear for itself,
 * such as the plate and the words on it. A part that lies on another one of the same group, and within it, hides nothing:
 * in the original the press at this place reached the button as well.
 */
export function whatCovers({ n, x, y }) {
  const node = window.__studyNodes?.[n];
  if (!node) return null;
  let stage = node;
  while (stage.parent) stage = stage.parent;
  const old = Boolean(window.egret?.Stage && stage instanceof window.egret.Stage),
    // Every classic text field listens for presses itself, to follow the links in its words.
    own = one => (one instanceof window.egret.TextField && !one.textFlow?.some(run => run.style?.href) ? 1 : 0),
    heard = (one, event) => one.$EventDispatcher?.[1]?.[event]?.length ?? Number(one.hasEventListener(event)),
    hears = one =>
      old
        ? heard(one, 'touchTap') > own(one) || heard(one, 'touchBegin') + heard(one, 'touchEnd') > 0
        : Boolean(one.touchEnabled && one.hitArea);
  let listener = node;
  // An object may take every press that falls into it, whatever it holds.
  for (let one = node.parent; one; one = one.parent) if (one.touchChildren === false) listener = one;
  while (listener && !hears(listener)) listener = listener.parent;
  if (!listener || listener === stage) return null;
  let hit = old ? stage.$hitTest(x, y) : stage.hitTest(x, y, { maxNodes: 65536 });
  const first = hit;
  while (hit) {
    if (hit === listener) return null;
    hit = hit.parent;
  }
  if (!old) {
    let part = first;
    while (part && !hears(part)) part = part.parent;
    const edgesOf = one => {
      const { x: left, y: top, width, height } = one.hitArea,
        ends = [left, left + width].flatMap(at => [top, top + height].map(down => one.localToGlobal(at, down)));
      return ['x', 'y'].flatMap(axis => [Math.min, Math.max].map(end => end(...ends.map(one => one[axis]))));
    };
    let around = part?.parent;
    while (around && around !== listener.parent) around = around.parent;
    if (around) {
      const [inner, outer] = [part, listener].map(edgesOf);
      if ([0, 2].every(n => inner[n] >= outer[n] - 1 && inner[n + 1] <= outer[n + 1] + 1)) return null;
    }
  }
  const nameOf = one => one?.name || one?.__class__ || one?.constructor?.name;
  const names = [];
  for (let one = first; one && one !== stage; one = one.parent) names.unshift(nameOf(one));
  return names.join(' > ') || 'nothing that hears a press';
}
