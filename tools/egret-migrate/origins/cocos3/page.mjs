// SPDX-License-Identifier: Apache-2.0
/**
 * Functions that run inside the page of a game made with Cocos Creator 3.8, for whoever plays it and looks at it. Each is
 * sent as text, so it uses nothing outside itself. They say the same things in the same shape as those for a game of
 * Egret 5 do, so that whatever finds, compares and presses goes by one tree for both.
 *
 * A build holds only the parts of the engine that its game needs, and `window.cc` holds fewer of them yet. What the page
 * itself was given as the module `cc` stands in `window.__cocos`.
 */

/**
 * Runs before the scripts of the page. Keeps the engine and a few tools for the other functions, and notes what is
 * painted, which nobody can ask for later.
 */
export function watchCocos() {
  const painted = (window.__cocosPainted = new WeakMap());
  /** What the others need to say where a node is, and which of them a finger reaches. */
  const toolsOf = cc => {
    const kinds = new Map(),
      /** A part of the engine by its name, also where the page has no name for it. */
      kind = name => {
        if (!kinds.has(name)) kinds.set(name, cc.js.getClassByName(name) ?? null);
        return kinds.get(name);
      },
      find = (node, name) => {
        const type = kind(name),
          found = type && node.getComponent(type);
        return found && found.enabled !== false ? found : null;
      },
      sceneNow = () => cc.director.getScene(),
      /** The cameras of the scene that are on, and the one drawn last at the end. */
      camerasNow = () =>
        (sceneNow()?.getComponentsInChildren(kind('cc.Camera') ?? 'cc.Camera') ?? [])
          .filter(one => one.enabledInHierarchy)
          .sort((one, two) => one.priority - two.priority);
    /** Turns places of the world into places on the stage. A camera that looks straight ahead does so by a fixed rule. */
    const eyesNow = () => {
      const { view } = cc,
        { canvas } = cc.game,
        [zoomX, zoomY] = [view.getScaleX(), view.getScaleY()],
        port = view.getViewportRect(),
        cameras = camerasNow(),
        eyes = new Map();
      return node => {
        const camera = cameras.findLast(one => one.visibility & node.layer);
        if (!camera) return undefined;
        if (!eyes.has(camera)) {
          const place = (x, y, z) => {
            const at = camera.worldToScreen(new cc.Vec3(x, y, z));
            return [(at.x - port.x) / zoomX, (canvas.height - port.y - at.y) / zoomY];
          };
          let look = place;
          if (camera.projection === 0) {
            const start = place(0, 0, 0),
              ways = [place(1000, 0, 0), place(0, 1000, 0), place(0, 0, 1000)].map(one =>
                one.map((value, n) => (value - start[n]) / 1000)
              );
            look = (x, y, z) => [0, 1].map(n => start[n] + x * ways[0][n] + y * ways[1][n] + z * ways[2][n]);
          }
          eyes.set(camera, look);
        }
        return eyes.get(camera);
      };
    };
    /** Where a place of a node lies on the stage. */
    const placeOf = (node, look) => {
      const m = node.worldMatrix;
      return (x, y) =>
        look(m.m00 * x + m.m04 * y + m.m12, m.m01 * x + m.m05 * y + m.m13, m.m02 * x + m.m06 * y + m.m14);
    };
    const hears = node => Boolean(node.eventProcessor?.shouldHandleEventTouch);
    /** Every node that hears a finger, the one that hears it first at the beginning. */
    const listenersNow = () => {
      const cameras = camerasNow(),
        found = [];
      (function visit(node) {
        if (!node.active) return;
        if (hears(node) && find(node, 'cc.UITransform'))
          found.push({ node, camera: cameras.findLastIndex(one => one.visibility & node.layer), nth: found.length });
        node.children.forEach(visit);
      })(sceneNow());
      return found.sort((one, two) => two.camera - one.camera || two.nth - one.nth).map(one => one.node);
    };
    /** Whether a finger at a place of the stage touches a node, as the engine itself judges it. */
    const touches = (node, x, y) => {
      const { view } = cc,
        port = view.getViewportRect(),
        at = new cc.Vec2(port.x + x * view.getScaleX(), cc.game.canvas.height - port.y - y * view.getScaleY());
      return find(node, 'cc.UITransform').hitTest(at, 0);
    };
    /** Whether whatever hears this node keeps it from those around it. */
    const keeps = node => Boolean(find(node, 'cc.Button') ?? find(node, 'cc.BlockInputEvents'));
    /** Who hears a finger at this place first, and those around it that hear of it as well. */
    const heardBy = (x, y, listeners = listenersNow()) => {
      const first = listeners.find(node => touches(node, x, y));
      if (!first) return [];
      const all = [first];
      for (let node = first; node && !keeps(node); node = node.parent)
        if (node !== first && hears(node)) all.push(node);
      return all;
    };
    return { kind, find, eyesNow, placeOf, hears, listenersNow, touches, heardBy };
  };
  const adopt = cc => {
    if (window.__cocos || !cc?.director) return;
    window.__cocos = cc;
    window.__cocosTools = toolsOf(cc);
    // The game fills the window, whatever page it was built for, and begins with its own first scene: the sign of the
    // engine and the numbers in the corner are none of the game.
    const start = cc.game.init;
    cc.game.init = function (given = {}) {
      const { overrideSettings: own = {} } = given,
        over = { screen: { exactFitScreen: true }, profiling: { showFPS: false }, splashScreen: { totalTime: 0 } };
      return start.call(this, {
        ...given,
        overrideSettings: {
          ...own,
          ...Object.fromEntries(Object.entries(over).map(([name, value]) => [name, { ...own[name], ...value }]))
        }
      });
    };
    const { Graphics } = cc,
      own = Graphics?.prototype;
    if (!own) return;
    const of = object => {
      if (!painted.has(object)) painted.set(object, { path: [], done: [] });
      return painted.get(object);
    };
    const around = (name, note) => {
      const original = own[name];
      if (typeof original !== 'function') return;
      own[name] = function (...given) {
        // One call may be made of others. Only the outer one is what the game asked for.
        const isInner = window.__cocosPaints;
        window.__cocosPaints = true;
        try {
          return original.apply(this, given);
        } finally {
          window.__cocosPaints = isInner;
          if (!isInner) note(of(this), given, this);
        }
      };
    };
    const spot = (it, ...places) => void it.path.push(...places);
    around('rect', (it, [x, y, w, h]) => ((it.kind = 'rect'), spot(it, [x, y], [x + w, y + h])));
    around('roundRect', (it, [x, y, w, h, r]) => {
      Object.assign(it, { kind: 'rect', round: r });
      spot(it, [x, y], [x + w, y + h]);
    });
    around('circle', (it, [x, y, r]) => ((it.kind = 'circle'), spot(it, [x - r, y - r], [x + r, y + r])));
    around('ellipse', (it, [x, y, a, b]) => ((it.kind = 'ellipse'), spot(it, [x - a, y - b], [x + a, y + b])));
    around('arc', (it, [x, y, r]) => ((it.kind = 'arc'), spot(it, [x - r, y - r], [x + r, y + r])));
    around('moveTo', (it, [x, y]) => spot(it, [x, y]));
    around('lineTo', (it, [x, y]) => spot(it, [x, y]));
    around('quadraticCurveTo', (it, [, , x, y]) => spot(it, [x, y]));
    around('bezierCurveTo', (it, [, , , , x, y]) => spot(it, [x, y]));
    const end = (it, words, object) => {
      if (it.done.length < 200)
        it.done.push({
          ...words,
          path: it.path,
          ...(it.kind && { kind: it.kind }),
          ...(it.round && { round: it.round })
        });
      // A path stays after it was filled, for a line around it.
      it.isDone = true;
      it.object = object;
    };
    const hex = one => `#${[one.r, one.g, one.b].map(value => value.toString(16).padStart(2, '0')).join('')}`;
    around('fill', (it, _, object) =>
      end(it, { fill: hex(object.fillColor), alpha: object.fillColor.a / 255 }, object)
    );
    around('stroke', (it, _, object) =>
      end(it, { line: object.lineWidth, colour: hex(object.strokeColor), alpha: object.strokeColor.a / 255 }, object)
    );
    around('clear', it => Object.assign(it, { path: [], done: [], kind: undefined, round: undefined }));
  };
  document.addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style');
    style.textContent = `html, body { margin: 0 !important; padding: 0 !important; overflow: hidden !important }
      h1.header, p.footer { display: none !important }
      #GameDiv { position: fixed !important; inset: 0 !important; margin: 0 !important; border: 0 !important }`;
    document.head.append(style);
  });
  // The page asks its loader for the engine before it starts the game.
  let loader;
  Object.defineProperty(window, 'System', {
    configurable: true,
    get: () => loader,
    set(given) {
      loader = given;
      const load = given?.import;
      if (typeof load !== 'function') return;
      given.import = function (...asked) {
        const made = load.apply(this, asked);
        return asked[0] === 'cc' ? made.then(cc => (adopt(cc), cc)) : made;
      };
    }
  });
}

/** What the engine calls itself, such as `3.8.8`. */
export function versionOfCocos() {
  const cc = window.__cocos ?? window.cc;
  return cc?.VERSION ?? cc?.ENGINE_VERSION ?? window.CocosEngine ?? null;
}

/** The size that the game was designed for, and how its stage fits a window, in the words of a page of Egret 5. */
export function cocosSettings() {
  const cc = window.__cocos ?? window.cc,
    size = cc?.view?.getDesignResolutionSize?.();
  if (!size) return {};
  const policy = cc.view.getResolutionPolicy?.(),
    kind = policy?._contentStrategy?.strategy ?? policy?.contentStrategy?.strategy;
  return {
    'content-width': String(size.width),
    'content-height': String(size.height),
    'scale-mode': ['exactFit', 'noBorder', 'showAll', 'fixedHeight', 'fixedWidth'][kind] ?? 'fixedHeight',
    'frame-rate': String(cc.game?.frameRate ?? 60)
  };
}

/**
 * Tells what the scene shows: every node that is on, with its place, its words, its picture and what is special about it.
 * `names` holds the names of the pictures and of the prefabs by their ids.
 */
export function describeCocos(names = {}) {
  const cc = window.__cocos,
    scene = cc?.director.getScene(),
    canvas = cc?.game.canvas;
  if (!scene || !canvas) return null;
  const { view } = cc,
    { kind, find, eyesNow, placeOf, hears } = window.__cocosTools,
    round = value => Math.round(value * 100) / 100,
    box = canvas.getBoundingClientRect(),
    { width: stageWidth, height: stageHeight } = view.getVisibleSize(),
    [zoomX, zoomY] = [view.getScaleX(), view.getScaleY()],
    port = view.getViewportRect(),
    dots = canvas.width / box.width || 1,
    hex = one => `#${[one.r, one.g, one.b].map(value => value.toString(16).padStart(2, '0')).join('')}`,
    nameOf = object => cc.js.getClassName(object) || 'cc.Node',
    eyeOf = eyesNow(),
    nodes = (window.__studyNodes = []);

  const boxAround = (at, left, top, width, height) => {
    const corners = [
        [left, top],
        [left + width, top],
        [left, top - height],
        [left + width, top - height]
      ].map(([x, y]) => at(x, y)),
      [low, high] = [Math.min, Math.max].map(end => [0, 1].map(n => end(...corners.map(corner => corner[n]))));
    return [low[0], low[1], high[0] - low[0], high[1] - low[1]].map(round);
  };
  const pictureOf = frame => {
    const id = frame.uuid ?? frame._uuid,
      { width = 0, height = 0 } = frame.originalSize ?? frame.rect ?? {};
    return names[id] ?? (id ? frame.name : '') ?? `(${round(width)}x${round(height)})`;
  };
  /** The part of the engine that says best what a node is. The script of the game itself says more than any of them. */
  const KINDS = [
    'cc.Button',
    'cc.Toggle',
    'cc.EditBox',
    'cc.PageView',
    'cc.ScrollView',
    'cc.Slider',
    'cc.ProgressBar',
    'cc.RichText',
    'cc.Label',
    'sp.Skeleton',
    'dragonBones.ArmatureDisplay',
    'cc.TiledMap',
    'cc.ParticleSystem2D',
    'cc.ParticleSystem',
    'cc.Mask',
    'cc.Graphics',
    'cc.Sprite',
    'cc.Camera',
    'cc.MeshRenderer',
    'cc.SkinnedMeshRenderer'
  ];
  const TOUCHES = ['touch-start', 'touch-move', 'touch-end', 'touch-cancel'];

  function describe(node) {
    if (!node.active || nodes.length >= 4000) return null;
    const parts = node.components.filter(one => one.enabled !== false),
      classes = parts.map(nameOf),
      told = {
        class:
          classes.find(name => !/^(?:cc|sp|dragonBones|jsb)\./.test(name)) ??
          KINDS.find(name => classes.includes(name)) ??
          'cc.Node',
        n: nodes.push(node) - 1
      };
    if (node.name) told.id = told.name = node.name;
    const made = names[node._prefab?.asset?._uuid];
    if (made && node._prefab.root === node) told.skin = made;
    const shape = find(node, 'cc.UITransform'),
      look = eyeOf(node),
      at = look && placeOf(node, look),
      { width = 0, height = 0 } = shape?.contentSize ?? {},
      { x: anchorX = 0, y: anchorY = 0 } = shape?.anchorPoint ?? {},
      left = -anchorX * width,
      top = (1 - anchorY) * height;
    if (at) {
      const [start, across, down] = [at(left, top), at(left + 1000, top), at(left, top - 1000)],
        [right, below] = [across, down].map(one => one.map((value, n) => value - start[n])),
        scale = [Math.hypot(...right) / 1000, Math.hypot(...below) / 1000],
        turned = (Math.atan2(right[1], right[0]) * 180) / Math.PI,
        leans = (Math.atan2(-below[0], below[1]) * 180) / Math.PI;
      told.at = [...start, width, height].map(round);
      if (scale.some(one => Math.abs(one - 1) > 0.001)) told.scale = scale.map(round);
      if (Math.abs(turned) > 0.05) told.turned = round(turned);
      if (Math.abs(leans - turned) > 0.05 && Math.abs(Math.abs(leans - turned) - 360) > 0.05) told.leans = round(leans);
    } else told.at = [0, 0, 0, 0];

    const opacity = find(node, 'cc.UIOpacity'),
      sprite = find(node, 'cc.Sprite'),
      label = find(node, 'cc.Label'),
      rich = find(node, 'cc.RichText'),
      paints = find(node, 'cc.Graphics'),
      mask = find(node, 'cc.Mask'),
      scroll = find(node, 'cc.ScrollView') ?? find(node, 'cc.PageView'),
      input = find(node, 'cc.EditBox');
    // What a picture or a text has of its own goes on to its children as well.
    const colour = (sprite ?? label)?.color,
      alpha = ((opacity?.opacity ?? 255) / 255) * ((colour?.a ?? 255) / 255);
    if (alpha !== 1) told.alpha = round(alpha);
    if (hears(node)) {
      const heard = TOUCHES.filter(event => node.eventProcessor.bubblingTarget?.hasEventListener?.(event));
      told.hears = heard.length ? heard : ['touch'];
    }
    if (sprite?.spriteFrame) {
      told.picture = pictureOf(sprite.spriteFrame);
      if (hex(sprite.color) !== '#ffffff') told.tint = hex(sprite.color);
      if (sprite.type === 1) {
        const { insetLeft = 0, insetTop = 0, insetRight = 0, insetBottom = 0 } = sprite.spriteFrame;
        told.grid = [insetLeft, insetTop, insetRight, insetBottom];
      }
      if (sprite.type === 2) told.fill = 'repeat';
      if (sprite.type === 3) told.filled = [sprite.fillType, round(sprite.fillStart), round(sprite.fillRange)];
      if (sprite.grayscale) told.filters = [{ kind: 'grey' }];
    }
    if (label) {
      const { horizontalAlign, verticalAlign, enableOutline } = label,
        lines = label.textLayoutData?.parsedString ?? String(label.string).split('\n');
      told.text = String(label.string);
      told.font = { size: label.actualFontSize || label.fontSize, color: hex(label.color), family: label.fontFamily };
      if (label.isBold) told.font.bold = true;
      if (label.isItalic) told.font.italic = true;
      const line = enableOutline ? [label.outlineWidth, label.outlineColor] : undefined,
        older = line ? null : find(node, 'cc.LabelOutline');
      if (line) told.font.stroke = [line[0], hex(line[1])];
      else if (older) told.font.stroke = [older.width, hex(older.color)];
      if (horizontalAlign !== 0) told.font.align = ['left', 'center', 'right'][horizontalAlign];
      if (verticalAlign !== 0) told.font.valign = ['top', 'middle', 'bottom'][verticalAlign];
      if (label.font && !label.useSystemFont && label.font.fntConfig) {
        told.bitmapFont = names[label.font._uuid] ?? label.font.name ?? true;
      }
      told.textSize = [round(width), round(height), lines.length];
      if (at && told.text) {
        const size = told.font.size,
          tall = Math.min(height, (lines.length + 0.26) * (label.lineHeight * (size / label.fontSize) || size)),
          pen = (window.__cocosPen ??= document.createElement('canvas').getContext('2d'));
        pen.font = `${label.isItalic ? 'italic ' : ''}${label.isBold ? 'bold ' : ''}${size}px ${label.fontFamily}`;
        const wide = told.bitmapFont
            ? width
            : Math.min(width || Infinity, Math.max(...lines.map(one => pen.measureText(one).width))),
          share = [0, 0.5, 1];
        told.textSize = [round(wide), round(tall), lines.length];
        told.ink = boxAround(
          at,
          left + (width - wide) * (share[horizontalAlign] ?? 0),
          top - (height - tall) * (share[verticalAlign] ?? 0),
          wide,
          tall
        );
      }
    } else if (rich) {
      told.textSize = [round(width), round(height), rich._lineCount ?? 1];
      if (at) told.ink = boxAround(at, left, top, width, height);
      told.text = rich.string.replace(/<br\s*\/?>/g, '\n').replace(/<[^>]*>/g, '');
      told.font = {
        size: rich.fontSize,
        color: hex(rich.fontColor ?? { r: 255, g: 255, b: 255 }),
        family: rich.fontFamily
      };
    }
    if (input) Object.assign(told, { input: 'text', text: input.string });
    const done = paints && window.__cocosPainted?.get(paints)?.done;
    if (done?.length) {
      const words = done.map(one =>
        one.fill
          ? `fill ${one.fill}${one.alpha < 1 ? ` ${round(one.alpha)}` : ''}`
          : `line ${one.line} ${one.colour}${one.alpha < 1 ? ` ${round(one.alpha)}` : ''}`
      );
      told.drawn = [...new Set(words)].slice(0, 12);
      const places = done.flatMap(one => one.path),
        [xs, ys] = [0, 1].map(n => places.map(place => place[n]));
      // The corner of the node is where the paper of a painting begins, and down is less in this engine.
      if (places.length)
        told.drawnAt = [
          Math.min(...xs) - left,
          top - Math.max(...ys),
          Math.max(...xs) - Math.min(...xs),
          Math.max(...ys) - Math.min(...ys)
        ].map(round);
    }
    if (mask && at) {
      told.mask = ['rectangle', 'ellipse', 'painting', 'picture'][mask.type] ?? 'rectangle';
      if (mask.type === 0 && !mask.inverted) told.clip = boxAround(at, left, top, width, height);
    }
    const button = find(node, 'cc.Button') ?? find(node, 'cc.Toggle');
    if (button && !button.interactable) told.enabled = false;
    const toggle = find(node, 'cc.Toggle');
    if (toggle) told.selected = toggle.isChecked;
    const bar = find(node, 'cc.ProgressBar') ?? find(node, 'cc.Slider');
    if (bar) told.value = round(bar.progress);
    if (scroll?.content) {
      const offset = scroll.getScrollOffset(),
        inner = scroll.content.getComponent(kind('cc.UITransform'))?.contentSize ?? { width: 0, height: 0 };
      told.scroll = [-offset.x, offset.y, inner.width, inner.height].map(round);
    }
    const grains = find(node, 'cc.ParticleSystem2D');
    if (grains) told.particles = { now: grains.particleCount, every: round(grains.emissionRate) };
    const puppet = find(node, 'sp.Skeleton') ?? find(node, 'dragonBones.ArmatureDisplay');
    if (puppet) {
      const track = puppet._state?.tracks?.[0] ?? puppet._state?.getCurrent?.(0);
      told.bones = {
        skeleton: puppet.skeletonData?.name ?? puppet.armatureName ?? '',
        clip: puppet.animation ?? puppet.animationName ?? '',
        ...(track && { at: round(track.trackTime ?? 0), of: round(track.animation?.duration ?? 0) }),
        speed: puppet.timeScale
      };
    }
    // The engine writes the words of a rich text into nodes of its own.
    const children = node.children
      .filter(child => !(rich && /^RICHTEXT_(?:CHILD|Image_CHILD)$/i.test(child.name)))
      .map(describe)
      .filter(Boolean);
    if (children.length) told.children = children;
    return told;
  }
  nodes.push(scene);
  const children = scene.children.map(describe).filter(Boolean),
    skin = names[scene.uuid] ?? scene.name;
  return {
    stage: [round(stageWidth), round(stageHeight)],
    view: [
      box.left + port.x / dots,
      box.top + port.y / dots,
      (stageWidth * zoomX) / dots,
      (stageHeight * zoomY) / dots
    ].map(round),
    objects: nodes.length,
    ...(nodes.length >= 4000 && { cut: true }),
    scene: scene.name,
    tree: { class: 'cc.Scene', skin, n: 0, at: [0, 0, round(stageWidth), round(stageHeight)], children }
  };
}

/**
 * Whether the scene has anything to draw now: `draws`, `empty`, or `none` without a scene. The sign of the engine that a
 * build shows first is no scene of the game.
 */
export function stateOfCocos() {
  const scene = window.__cocos?.director.getScene();
  if (!scene) return 'none';
  const { find } = window.__cocosTools,
    DRAWN = ['cc.Sprite', 'cc.Label', 'cc.Graphics', 'cc.MeshRenderer', 'cc.SkinnedMeshRenderer', 'sp.Skeleton'].concat(
      ['dragonBones.ArmatureDisplay', 'cc.TiledLayer', 'cc.ParticleSystem2D', 'cc.ParticleSystem', 'cc.Terrain']
    ),
    draws = node =>
      node.active &&
      find(node, 'cc.UIOpacity')?.opacity !== 0 &&
      (DRAWN.some(name => find(node, name)) || node.children.some(draws));
  return scene.children.some(draws) ? 'draws' : 'empty';
}

/**
 * Tells, after `describeCocos` has numbered what the scene shows, which of those nodes a finger can press or drag now,
 * and where. Only the one that hears a finger first at its place counts. What only keeps a finger from what lies below it
 * does nothing itself.
 */
export function findPressableInCocos() {
  const cc = window.__cocos;
  if (!cc?.director.getScene()) return [];
  const { find, eyesNow, placeOf, hears, listenersNow, heardBy } = window.__cocosTools,
    { width: stageWidth, height: stageHeight } = cc.view.getVisibleSize(),
    listeners = listenersNow(),
    eyeOf = eyesNow(),
    found = [];
  for (const [n, node] of (window.__studyNodes ?? []).entries()) {
    const shape = node.isValid && node !== cc.director.getScene() && find(node, 'cc.UITransform');
    if (!shape || !hears(node)) continue;
    const scroll = find(node, 'cc.ScrollView') ?? find(node, 'cc.PageView'),
      button = find(node, 'cc.Button') ?? find(node, 'cc.Toggle'),
      input = find(node, 'cc.EditBox'),
      slider = find(node, 'cc.Slider');
    if (button && !button.interactable) continue;
    if (find(node, 'cc.BlockInputEvents') && !scroll && !button && !input && !slider) continue;
    const { width, height } = shape.contentSize,
      { x: anchorX, y: anchorY } = shape.anchorPoint,
      look = eyeOf(node),
      at = look?.call ? placeOf(node, look) : undefined;
    if (!at || !(width > 0 && height > 0)) continue;
    // Its middle may be out of the window or lie under something else, while a corner of it can be pressed.
    const place = [
      [0.5, 0.5],
      [0.25, 0.5],
      [0.75, 0.5],
      [0.5, 0.25],
      [0.5, 0.75]
    ]
      .map(([across, up]) => at((across - anchorX) * width, (up - anchorY) * height))
      .find(([x, y]) => x > 0 && y > 0 && x < stageWidth && y < stageHeight && heardBy(x, y, listeners).includes(node));
    if (!place) continue;
    let by;
    if (scroll) {
      const inner = scroll.content && find(scroll.content, 'cc.UITransform')?.contentSize,
        down = scroll.vertical !== false && inner?.height > height + 2,
        across = scroll.horizontal !== false && inner?.width > width + 2;
      if (!down && !across) continue;
      // A page turns once it was pulled over half of the window.
      const far = find(node, 'cc.PageView') ? 0.6 : 0;
      by = down ? [0, -Math.max(140, far * height)] : [-Math.max(140, far * width), 0];
    } else if (slider) by = slider.direction === 0 ? [width / 4, 0] : [0, -height / 4];
    found.push({ n, kind: by ? 'drag' : input ? 'input' : 'tap', ...(by && { by }), x: place[0], y: place[1] });
  }
  return found;
}

/**
 * What a press at a place of the stage reaches instead of the node `n` or of what hears for it. Nothing when the press
 * reaches it, or when nobody hears for it at all.
 */
export function coversInCocos({ n, x, y }) {
  const node = window.__studyNodes?.[n];
  if (!node?.isValid) return null;
  const { hears, heardBy } = window.__cocosTools;
  let listener = node;
  while (listener && !hears(listener)) listener = listener.parent;
  if (!listener) return null;
  const heard = heardBy(x, y);
  if (heard.includes(listener)) return null;
  const names = [];
  for (let one = heard[0]; one?.parent; one = one.parent) names.unshift(one.name);
  return names.join(' > ') || 'nothing that hears a press';
}

/** Where the middle of a node is in the page. `source` is a function that gives the node. */
export function centerInCocos(source) {
  const node = (0, eval)(`(${source})`)(),
    cc = window.__cocos,
    { find, eyesNow, placeOf } = window.__cocosTools,
    shape = node?.isValid && find(node, 'cc.UITransform');
  if (!shape) throw new Error(`No node in the scene to press: ${source}`);
  const { width, height } = shape.contentSize,
    { x: anchorX, y: anchorY } = shape.anchorPoint,
    [x, y] = placeOf(node, eyesNow()(node))((0.5 - anchorX) * width, (0.5 - anchorY) * height),
    { canvas } = cc.game,
    box = canvas.getBoundingClientRect(),
    dots = canvas.width / box.width || 1,
    port = cc.view.getViewportRect();
  return {
    x: box.left + (port.x + x * cc.view.getScaleX()) / dots,
    y: box.top + (port.y + y * cc.view.getScaleY()) / dots
  };
}

/**
 * Runs before the scripts of the page and after `controlPage`. It keeps since which frame each text has been in the
 * scene, as `keepAges` does for a game of Egret 5.
 */
export function keepCocosAges() {
  let since = new Map(),
    frame = 0;
  const frameNow = () => {
    const cc = window.__cocos,
      canvas = cc?.game.canvas;
    if (!canvas || !cc.director.getScene()) return undefined;
    const box = canvas.getBoundingClientRect(),
      dots = canvas.width / box.width || 1,
      port = cc.view.getViewportRect(),
      { width, height } = cc.view.getVisibleSize();
    return {
      stage: [width, height],
      view: [
        box.left + port.x / dots,
        box.top + port.y / dots,
        (width * cc.view.getScaleX()) / dots,
        (height * cc.view.getScaleY()) / dots
      ]
    };
  };
  window.__compare.after.push(() => {
    frame++;
    const now = new Map(),
      scene = window.__cocos?.director.getScene(),
      nodes = scene ? [...scene.children] : [],
      tools = window.__cocosTools;
    while (nodes.length) {
      const node = nodes.pop();
      if (!node.active) continue;
      const rich = tools.find(node, 'cc.RichText'),
        words = (tools.find(node, 'cc.Label') ?? rich ?? tools.find(node, 'cc.EditBox'))?.string;
      if (words !== undefined && String(words) !== '') now.set(String(words), since.get(String(words)) ?? frame);
      if (!rich) nodes.push(...node.children);
    }
    since = now;
  });
  window.__moment = () => ({
    ...{ now: performance.now(), frame: frameNow() },
    ...{ rest: window.__compare.rest, random: window.__compare.random, day: window.__compare.day },
    pictures: 1,
    ages: [...since].map(([words, first]) => [words, frame - first])
  });
}
