// SPDX-License-Identifier: Apache-2.0
/**
 * Runs inside the page of a game of Egret 7 that Wing's runtime started, and tells what its stage shows in the same form
 * as `describeStage` does for a classic game. The name of an object and the picture that a part of the interface shows
 * say what it stands for; without them it still has its place, its words and its colour. `calls` tells by its slot what the
 * original calls a picture: one that the code put on the stage by itself is known by that as well, and so is one whose slot
 * has another name.
 */
export function describeGame(calls = {}) {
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
      // Words of its own were there before, and wait until they are wanted again.
      if (piece.text !== undefined) continue;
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
    pictureNames = new Map(
      pictures
        ? Object.entries(calls)
            .map(([slot, name]) => [pictures.art(slot), name])
            .filter(([art]) => art)
        : []
    );

  const nodes = (window.__studyNodes = []);
  function describe(node) {
    if (node.visible === false || node.isDisposed || nodes.length >= 6000) return null;
    const told = { class: node.constructor.name.replace(/^_/, ''), n: nodes.push(node) - 1 },
      // What a part of the interface was given to show; words of the engine carry it themselves.
      look = node.look !== null && typeof node.look === 'object' ? node.look : node;
    if (node.name) told.id = node.name;
    const picture = look.picture ?? pictureNames.get(node.textureLease);
    if (typeof picture === 'string') told.picture = picture;
    if ((calls[picture] ?? picture) !== picture) told.called = calls[picture];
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
    // The words of a button or a field are those of the label in it, which goes by the name of the whole then.
    const saysMore = one => one.text !== undefined || one.children?.some(saysMore),
      goBy = one => {
        if (one.text !== undefined && words.includes(one.text)) one.id ??= told.id;
        one.children?.forEach(goBy);
      };
    if (!words || children.some(saysMore)) {
      if (words && told.id) children.forEach(goBy);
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
    // The canvas shows all of the stage, of which the window may leave out a part of a unit.
    { width, height } = game.browser?.frame ?? game.screen;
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
 * say, and which press it came after. For a sound without a file it keeps what the code makes it of.
 */
export function hearSounds() {
  const { sounds } = window.__compare,
    kept = new Map(),
    notes = [],
    decoded = new WeakMap(),
    blobs = new Map(),
    ways = new WeakMap(),
    goals = new WeakMap(),
    plans = new WeakMap(),
    noted = new WeakMap(),
    numbered = new WeakMap();
  let presses = 0,
    pressed = 0,
    buffers = 0;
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
      'setTargetAtTime',
      'setValueCurveAtTime',
      'cancelScheduledValues'
    ]) {
      const original = Param[name];
      Param[name] = function (...args) {
        if (typeof args[0] === 'number' && args.length > 1) goals.set(this, args[0]);
        const plan = planOf(this);
        plan.push([name, ...args]);
        // Of a number that is moved all the time only the last calls still count.
        if (plan.length > 99) plan.splice(0, 50);
        return original.apply(this, args);
      };
    }
    const own = Object.getOwnPropertyDescriptor(Param, 'value');
    Object.defineProperty(Param, 'value', {
      ...own,
      set(value) {
        goals.delete(this);
        planOf(this).splice(0, Infinity, ['setValueAtTime', value, -Infinity]);
        own.set.call(this, value);
      }
    });
  }
  /** What a number was told to do so far, one call after another. It begins with the value that it had before that. */
  function planOf(param) {
    if (!plans.has(param)) plans.set(param, [['setValueAtTime', param.value, -Infinity]]);
    return plans.get(param);
  }
  const tidy = seconds => Math.round(seconds * 1e5) / 1e5;
  /** What a number does from a moment on: the value that it has by then, and what it is told for later, by the time from there. */
  const goesOn = (param, from) => {
    let value,
      calls = [];
    for (const [name, ...args] of planOf(param)) {
      if (name === 'cancelScheduledValues') {
        calls = calls.filter(([, , time]) => time < tidy(args[0] - from));
        continue;
      }
      const [to, at, more] = args,
        isCurve = name === 'setValueCurveAtTime',
        time = tidy(at - from),
        // A curve goes on for a while, and a target is only drawn nearer from its moment on.
        isOver = isCurve ? time + more <= 0 : name === 'setTargetAtTime' ? time < 0 : time <= 0;
      if (isOver) value = isCurve ? to.at(-1) : to;
      else calls.push([name, isCurve ? Array.from(to) : to, Math.max(0, time), ...(more === undefined ? [] : [more])]);
    }
    return calls.length ? [value, calls] : value;
  };
  const NUMBERS = { GainNode: ['gain'], BiquadFilterNode: ['frequency', 'detune', 'Q', 'gain'] };
  /** What lies between a node and the speakers. An empty one is the speakers, and what changes no loudness is left out. */
  const wayOut = (node, from, before = []) =>
    [...(ways.get(node) ?? [])].flatMap(next => {
      if (next === next.context.destination) return [{}];
      if (before.includes(next)) return [];
      const kind = next.constructor.name,
        to = wayOut(next, from, [...before, next]);
      if (!NUMBERS[kind] || !to.length) return to;
      return [
        {
          ...{ kind, type: next.type, to },
          numbers: Object.fromEntries(NUMBERS[kind].map(name => [name, goesOn(next[name], from)]))
        }
      ];
    });
  /** All that tells how a sound without a file sounds. Two that are alike have the same text. */
  const makingOf = (node, from, offset, seconds) => {
    const { buffer, loop, context } = node,
      isWave = buffer === undefined,
      own = isWave ? ['frequency', 'detune'] : ['playbackRate'];
    if (!isWave && !numbered.has(buffer)) numbered.set(buffer, ++buffers);
    return JSON.stringify({
      ...(isWave ? { wave: node.type } : { buffer: numbered.get(buffer), loop, offset }),
      wait: tidy(from - context.currentTime),
      // Of what goes on for ever a second is enough to know it.
      seconds: tidy(Math.min(60, seconds ?? (isWave || loop ? 1 : buffer.duration - offset))),
      numbers: Object.fromEntries(own.map(name => [name, goesOn(node[name], from)])),
      to: wayOut(node, from)
    });
  };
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
    owner[name] = function (when = 0, offset = 0, ...rest) {
      const at = sounds.length,
        { context } = this,
        from = context && Math.max(when, context.currentTime),
        result = original.call(this, when, offset, ...rest);
      if (sounds.length === at) return result;
      const note = (notes[at] = {
        source: this,
        key: keyOf(this),
        // Cocos Creator takes the samples out of a sound that is over.
        seconds: this.buffer?.duration,
        press: presses,
        called: performance.now(),
        since: performance.now() - pressed,
        on: true
      });
      noted.set(this, note);
      this.addEventListener('ended', () => (note.on = false), { once: true });
      // A game says how loud a sound is before it plays it or right after.
      queueMicrotask(() => {
        note.level = loudness(this);
        sounds[at][3] = Math.round(note.level * 100) / 100;
        if (context && !note.key && this.buffer !== null) note.making = makingOf(this, from, offset, sounds[at][4]);
      });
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
  watch(window.OscillatorNode?.prototype, 'start', () => undefined);
  for (const kind of [window.AudioBufferSourceNode, window.OscillatorNode]) {
    const stop = kind?.prototype.stop;
    if (stop)
      kind.prototype.stop = function (when = 0) {
        if (noted.has(this) && when <= this.context.currentTime) noted.get(this).on = false;
        return stop.call(this, when);
      };
  }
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
  window.__heard = { kept, notes, prints: new Map(), asked: 0, told: 0, decode, loudness, presses: () => presses };
}

/**
 * What a page played since it was asked last, and which sounds are on now, by their numbers since the page was loaded.
 * Each sound comes with the hash of the file behind it. One that is not in `known` also comes with its length and how
 * loud it is from moment to moment, by which `printsOf` finds it in another file. What the code makes in one frame is one
 * sound, as a coin of two waves is made at once in another game. It has `made`, and as its volume how loud it gets.
 */
export async function playedSounds(known) {
  const heard = window.__heard,
    { kept, notes, prints, decode, loudness } = heard,
    { sounds } = window.__compare,
    from = heard.asked;
  heard.asked = sounds.length;
  const hashOf = async bytes => {
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      return Array.from(digest, one => one.toString(16).padStart(2, '0')).join('');
    },
    printFile = async key => {
      const bytes = await kept.get(key);
      if (!bytes) return {};
      const sha256 = await hashOf(bytes);
      return { sha256, ...(known && !known.includes(sha256) && (await window.__printSound(bytes, decode))) };
    },
    printMade = async parts => {
      const drawn = await window.__drawSounds(parts.map(one => [JSON.parse(one.making), one.source.buffer]));
      return {
        sha256: await hashOf(drawn.getChannelData(0)),
        ...(await window.__printSound(drawn)),
        made: true
      };
    };
  const told = [];
  for (let n = from; n < sounds.length; n++) {
    const note = notes[n] ?? {},
      { key: file, making, press, since, called, source } = note;
    if (note.index !== undefined) continue;
    const parts = making ? notes.slice(n).filter(one => one?.making && one.called === called) : [note],
      key = file ?? parts.map(one => one.making).join();
    if (key && !prints.has(key)) prints.set(key, making ? printMade(parts) : printFile(key));
    const [at, name, , volume] = sounds[n],
      seconds = note.seconds ?? source?.buffer?.duration ?? source?.duration ?? sounds[n][4],
      { loud, high, tones, ...print } = (await prints.get(key)) ?? {},
      most = print.made && Math.max(...loud);
    for (const one of parts) Object.assign(one, { index: heard.told, most });
    told.push({
      index: heard.told++,
      at,
      name: making ? parts.map(one => sounds[notes.indexOf(one)][1]).join(' + ') : name,
      loop: parts.some(one => sounds[notes.indexOf(one)][2]),
      volume: most ?? volume,
      press,
      since: Math.round(since ?? 0),
      seconds: Number.isFinite(seconds) ? seconds : null,
      ...print,
      ...(known && loud && { loud, high, tones })
    });
  }
  const on = notes.flatMap(note => {
    if (!note?.on || note.source.paused) return [];
    const { index, most, level, source } = note,
      // How loud a sound is that the code made shows in its print. A game may turn it up or down since.
      volume = most === undefined ? loudness(source) : most * (level ? loudness(source) / level : 1);
    return [{ index, volume: Math.round(volume * 1e4) / 1e4 }];
  });
  return { sounds: told, on };
}

/**
 * Gives a page `__printSound`: how long a sound is, and for every eightieth of a second of its first minute how loud it is
 * and how loud what is high in it. The same sound has the same print in another file format and at another volume. `tones`
 * tells for the first ten seconds how high it is, in hertz. Noise has no tone, and neither have most things at once: 0.
 */
export function printSounds() {
  const RATE = 16000;
  /** How much a sound is like itself so many samples before, for four such lengths. A tone may glide in a longer time. */
  const likeness = (samples, at, lag) => {
    const end = Math.min(samples.length, at + Math.min(800, Math.max(100, lag * 4)));
    let both = 0,
      before = 0,
      after = 0;
    if (end - at < lag * 2) return 0;
    for (let i = at + lag; i < end; i++) {
      both += samples[i] * samples[i - lag];
      before += samples[i - lag] ** 2;
      after += samples[i] ** 2;
    }
    return both / (Math.sqrt(before * after) || 1);
  };
  const toneAt = (samples, at) => {
    const like = Array.from({ length: 402 }, (_, lag) => (lag < 3 ? NaN : likeness(samples, at, lag))),
      tops = like.flatMap((value, lag) => (value > like[lag - 1] && value >= like[lag + 1] ? [lag] : [])),
      most = Math.max(...tops.map(lag => like[lag]));
    if (!(most > 0.85)) return 0;
    // It is as much like itself after two of its waves. Between two samples lies the top of a curve.
    const lag = tops.find(one => like[one] >= most * 0.95),
      [a, b, c] = [like[lag - 1], like[lag], like[lag + 1]];
    return Math.round((RATE / (lag + (a - c) / (2 * (a - 2 * b + c) || 1))) * 10) / 10;
  };
  window.__printSound = async (sound, decode = BaseAudioContext.prototype.decodeAudioData) => {
    const buffer =
      sound instanceof AudioBuffer
        ? sound
        : await decode.call(new OfflineAudioContext(1, 1, RATE), sound.slice(0)).catch(() => null);
    if (!buffer) return {};
    const { length, duration, numberOfChannels } = buffer,
      channels = Array.from({ length: numberOfChannels }, (_, index) => buffer.getChannelData(index)),
      window = RATE / 80,
      loud = [],
      high = [],
      tones = [];
    for (let at = 0; at < Math.min(length, RATE * 60); at += window) {
      const end = Math.min(at + window, length);
      let all = 0,
        fast = 0;
      for (const samples of channels)
        for (let i = at; i < end; i++) {
          all += samples[i] ** 2;
          fast += (samples[i] - (samples[i - 1] ?? 0)) ** 2;
        }
      for (const [list, sum] of [
        [loud, all],
        [high, fast]
      ])
        list.push(Math.round(Math.sqrt(sum / (end - at) / channels.length) * 1e5) / 1e5);
      if (at < RATE * 10) tones.push(toneAt(channels[0], at));
    }
    return { seconds: duration, loud, high, tones };
  };
}

/** Gives a page `__drawSounds`, which draws what the code makes in one frame, by what `hearSounds` told of it. */
export function drawSounds() {
  const RATE = 16000;
  const follow = (node, numbers) => {
      for (const [name, plan] of Object.entries(numbers)) {
        const [value, calls] = Array.isArray(plan) ? plan : [plan, []],
          param = node[name];
        param.value = value;
        // What a number glides away from counts from the moment in which the sound begins.
        if (calls.length && node.begins) param.setValueAtTime(value, node.begins);
        for (const [call, to, time, ...more] of calls) param[call](to, node.begins + time, ...more);
      }
    },
    lead = (node, ways) => {
      for (const { kind, type, to, numbers } of ways) {
        if (kind === undefined) {
          node.connect(node.context.destination);
          continue;
        }
        const next = Object.assign(new window[kind](node.context, type && { type }), { begins: node.begins });
        follow(next, numbers);
        node.connect(next);
        lead(next, to);
      }
    };
  window.__drawSounds = parts => {
    const seconds = Math.max(...parts.map(([one]) => one.wait + one.seconds)),
      context = new OfflineAudioContext(1, Math.max(1, Math.ceil(Math.min(60, seconds) * RATE)), RATE);
    for (const [{ wave, loop, offset, wait, seconds, numbers, to }, buffer] of parts) {
      const node = buffer ? new AudioBufferSourceNode(context, { buffer, loop }) : new OscillatorNode(context);
      node.begins = wait;
      if (wave && wave !== 'custom') node.type = wave;
      follow(node, numbers);
      lead(node, to);
      node.start(...(offset ? [wait, offset] : [wait]));
      node.stop(wait + seconds);
    }
    return context.startRendering();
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
