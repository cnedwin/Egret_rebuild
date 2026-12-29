// SPDX-License-Identifier: Apache-2.0
/** What the page tells the engine about the game, once its scripts have run. */
export function pageSettings() {
  const player = document.querySelector('.egret-player');
  return Object.fromEntries(
    [...(player?.attributes ?? [])].flatMap(({ name, value }) =>
      name.startsWith('data-') ? [[name.slice('data-'.length), value]] : []
    )
  );
}

/**
 * Runs inside the page of a classic game and tells what its stage shows: every visible object with its place, its words,
 * its picture and what is special about it. `keys` are the names of the resources, to say which picture an object uses.
 */
export function describeStage(keys) {
  const player = document.querySelector('.egret-player')?.['egret-player'],
    stage = player?.stage ?? player?.player?.stage;
  if (!stage) return null;
  const { egret, eui, RES } = window,
    is = (object, name) => object !== null && typeof object === 'object' && egret.is(object, name),
    round = value => Math.round(value * 100) / 100;
  const classOf = object => {
    const own = Object.getPrototypeOf(object);
    return Object.hasOwn(own, '__class__') ? own.__class__ : own.constructor.name;
  };
  /** The files of the skins that a theme holds as scripts. */
  const skinFiles = new Map(Object.entries(window.generateEUI?.paths ?? {}).map(([file, skin]) => [skin, file]));
  const textures = (window.__studyTextures ??= new Map());
  if (RES?.getRes)
    for (const key of keys) {
      if (textures.has(key)) continue;
      let found;
      try {
        found = RES.getRes(key);
      } catch {
        continue;
      }
      if ([egret.Texture, egret.BitmapFont].some(kind => kind && found instanceof kind))
        textures.set(key, found), textures.set(found, key);
    }
  const pictureOf = object => {
    if (typeof object.source === 'string') return object.source;
    const texture = object.texture ?? object.source;
    if (!texture) return null;
    return (
      textures.get(texture) ??
      (texture instanceof egret.RenderTexture
        ? '(painted while running)'
        : `(${texture.textureWidth}x${texture.textureHeight})`)
    );
  };
  const colour = value => '#' + (value >>> 0).toString(16).padStart(6, '0');
  const filterOf = filter => {
    const kind = classOf(filter).replace(/^egret\./, ''),
      told = { kind };
    for (const name of [
      'color',
      'alpha',
      'blurX',
      'blurY',
      'strength',
      'distance',
      'angle',
      'inner',
      'knockout',
      'hideObject'
    ])
      if (filter[name] !== undefined && filter[name] !== false)
        told[name] = name === 'color' ? colour(filter[name]) : round(filter[name]);
    if (filter.matrix) told.matrix = Array.from(filter.matrix, round);
    return told;
  };
  const moving = new Map();
  for (const tween of egret.Tween?._tweens ?? []) {
    const target = tween._target;
    if (target && !tween.paused)
      moving.set(target, [...(moving.get(target) ?? []), { ms: tween.duration, ...(tween.loop && { loop: true }) }]);
  }
  /** The names that a skin or its host gives to objects. */
  const ids = new Map(),
    painted = object => object.graphics?.$renderNode?.drawData ?? [];
  /** The words that lead somewhere when they are pressed, each with its place. */
  const linksOf = text => {
    const share = { left: 0, top: 0, center: 0.5, middle: 0.5, right: 1, bottom: 1 },
      found = [];
    let y = Math.max(0, text.height - text.textHeight) * (share[text.verticalAlign] ?? 0);
    for (const { elements, width, height } of text.$getLinesArr?.() ?? []) {
      let x = (text.width - width) * (share[text.textAlign] ?? 0);
      for (const one of elements) {
        const { x: left, y: top } = text.localToGlobal(x, y);
        if (one.style?.href) found.push({ text: one.text, at: [left, top, one.width, height].map(round) });
        x += one.width;
      }
      y += height + text.lineSpacing;
    }
    return found;
  };
  const EVENTS = [
    'touchTap',
    'touchBegin',
    'touchMove',
    'touchEnd',
    'touchReleaseOutside',
    'change',
    'itemTap',
    'enterFrame'
  ];
  const nodes = (window.__studyNodes = []);

  /** The box on the stage around a rectangle of an object: its corner and its size. */
  const boxAround = (object, { x, y, width, height }) => {
    const corners = [
      [x, y],
      [x + width, y],
      [x, y + height],
      [x + width, y + height]
    ].map(([across, down]) => {
      const { x: left, y: top } = object.localToGlobal(across, down);
      return [left, top];
    });
    const [left, top] = [0, 1].map(i => Math.min(...corners.map(corner => corner[i])));
    return [
      left,
      top,
      Math.max(...corners.map(corner => corner[0])) - left,
      Math.max(...corners.map(corner => corner[1])) - top
    ].map(round);
  };
  function describe(object) {
    if (!object.visible || nodes.length >= 4000) return null;
    const name = classOf(object),
      told = { class: name, n: nodes.push(object) - 1 };
    if (is(object, 'eui.Component') && object.skin) {
      told.skin = classOf(object.skin);
      if (!told.skin || told.skin === 'eui.Skin')
        told.skin = typeof object.skinName === 'string' ? object.skinName : undefined;
      // Where a skin names no class, or a theme holds it as a script, its class is called otherwise here than in its file.
      const name = skinFiles.get(object.skin.constructor) ?? object.skinName;
      if (typeof name === 'string' && name !== told.skin) told.skinName = name;
      for (const id of object.skin.skinParts ?? [])
        if (object[id] && typeof object[id] === 'object') ids.set(object[id], id);
      if (object.currentState) told.state = object.currentState;
    }
    if (ids.has(object)) told.id = ids.get(object);
    else if (object.name) told.name = object.name;
    const { width, height } = object,
      start = object.localToGlobal(0, 0),
      across = object.localToGlobal(1000, 0),
      down = object.localToGlobal(0, 1000),
      scaleX = Math.hypot(across.x - start.x, across.y - start.y) / 1000,
      scaleY = Math.hypot(down.x - start.x, down.y - start.y) / 1000,
      turned = (Math.atan2(across.y - start.y, across.x - start.x) * 180) / Math.PI,
      leans = (Math.atan2(-(down.x - start.x), down.y - start.y) * 180) / Math.PI;
    told.at = [round(start.x), round(start.y), round(width), round(height)];
    if (Math.abs(scaleX - 1) > 0.001 || Math.abs(scaleY - 1) > 0.001) told.scale = [round(scaleX), round(scaleY)];
    if (Math.abs(turned) > 0.05) told.turned = round(turned);
    if (Math.abs(leans - turned) > 0.05 && Math.abs(Math.abs(leans - turned) - 360) > 0.05) told.leans = round(leans);
    if (object.alpha !== 1) told.alpha = round(object.alpha);
    if (object.blendMode !== 'normal') told.blend = object.blendMode;
    if (object.tint !== undefined && object.tint !== 0xffffff) told.tint = colour(object.tint);
    if (object.scrollRect)
      told.window = [object.scrollRect.x, object.scrollRect.y, object.scrollRect.width, object.scrollRect.height].map(
        round
      );
    const clip = object.scrollRect ?? (object.mask instanceof egret.Rectangle ? object.mask : undefined);
    if (clip) told.clip = boxAround(object, clip);
    if (object.mask)
      told.mask =
        object.mask instanceof egret.Rectangle
          ? [object.mask.x, object.mask.y, object.mask.width, object.mask.height].map(round)
          : (ids.get(object.mask) ?? classOf(object.mask));
    if (object.filters?.length) told.filters = object.filters.map(filterOf);
    if (object.cacheAsBitmap) told.cached = true;
    if (moving.has(object)) told.moving = moving.get(object);
    const heard = EVENTS.filter(event => object.hasEventListener(event));
    if (heard.length) told.hears = heard;
    if (object.touchEnabled === false && heard.some(event => /^touch/.test(event))) told.deaf = true;

    if (is(object, 'egret.TextField')) {
      told.text = object.text;
      told.font = { size: object.size, color: colour(object.textColor), family: object.fontFamily };
      if (object.bold) told.font.bold = true;
      if (object.italic) told.font.italic = true;
      if (object.stroke) told.font.stroke = [object.stroke, colour(object.strokeColor)];
      if (object.textAlign !== 'left') told.font.align = object.textAlign;
      if (object.verticalAlign !== 'top') told.font.valign = object.verticalAlign;
      if (object.lineSpacing) told.font.lineSpacing = object.lineSpacing;
      told.textSize = [round(object.textWidth), round(object.textHeight), object.numLines];
      const share = { left: 0, top: 0, center: 0.5, middle: 0.5, right: 1, bottom: 1 },
        x = (width - object.textWidth) * (share[object.textAlign] ?? 0),
        y = Math.max(0, height - object.textHeight) * (share[object.verticalAlign] ?? 0);
      told.ink = boxAround(object, { x, y, width: object.textWidth, height: object.textHeight });
      if (object.type === 'input') told.input = object.inputType ?? 'text';
      const runs = object.textFlow ?? [],
        links = runs.some(run => run.style?.href);
      // Every text field listens for presses itself, to follow the links in its words.
      if (told.hears && !links && !(object.$EventDispatcher?.[1]?.touchTap?.length > 1))
        told.hears = heard.filter(event => event !== 'touchTap');
      if (told.hears?.length === 0) delete told.hears;
      if (runs.length > 1 || Object.keys(runs[0]?.style ?? {}).length)
        told.runs = runs.map(run => {
          const { target, ...style } = run.style ?? {};
          return [run.text, Object.fromEntries(Object.entries(style).filter(([, value]) => typeof value !== 'object'))];
        });
      if (links) told.links = linksOf(object);
      return told;
    }
    if (is(object, 'egret.BitmapText')) {
      // The letters cover less than the ways from one to the next add up to. Eight numbers say what is drawn of each, the
      // last four where.
      const quads = object.$getRenderNode?.()?.drawData ?? [],
        side = (from, pick) => pick(...quads.filter((_, i) => i % 8 === from)),
        ends = from => Math.max(...quads.flatMap((value, i) => (i % 8 === from ? [value + quads[i + 2]] : [])));
      if (quads.length >= 8 && quads.length % 8 === 0) {
        const [x, y] = [side(4, Math.min), side(5, Math.min)];
        told.ink = boxAround(object, { x, y, width: ends(4) - x, height: ends(5) - y });
      }
      return {
        ...{ ...told, text: object.text },
        bitmapFont: typeof object.font === 'string' ? object.font : (textures.get(object.font) ?? true)
      };
    }
    if (is(object, 'egret.Bitmap')) {
      told.picture = pictureOf(object);
      if (object.scale9Grid)
        told.grid = [object.scale9Grid.x, object.scale9Grid.y, object.scale9Grid.width, object.scale9Grid.height].map(
          round
        );
      if (object.fillMode && object.fillMode !== 'scale') told.fill = object.fillMode;
      return told;
    }
    if (is(object, 'eui.Rect')) {
      told.rect = {
        color: colour(object.fillColor),
        ...(object.fillAlpha !== 1 && { alpha: round(object.fillAlpha) })
      };
      if (object.ellipseWidth) told.rect.round = [object.ellipseWidth / 2, object.ellipseHeight / 2];
      if (object.strokeAlpha && object.strokeWeight)
        told.rect.stroke = [object.strokeWeight, colour(object.strokeColor), round(object.strokeAlpha)];
    } else if (painted(object).length) {
      const drawn = painted(object).map(one =>
        one.lineWidth !== undefined
          ? `line ${one.lineWidth} ${colour(one.lineColor)}`
          : one.gradientType
            ? `${one.gradientType} gradient`
            : `fill ${colour(one.fillColor)}${one.fillAlpha < 1 ? ' ' + round(one.fillAlpha) : ''}`
      );
      told.drawn = [...new Set(drawn)].slice(0, 12);
      const bounds = object.graphics.$renderNode;
      told.drawnAt = [bounds.x, bounds.y, bounds.width, bounds.height].map(value => round(value ?? 0));
    }
    if (window.dragonBones && object.armature && object.animation) {
      const { animation } = object,
        now = animation.lastAnimationState;
      told.bones = {
        skeleton: object.armature.name,
        clip: animation.lastAnimationName,
        at: round(now?.currentTime ?? 0),
        of: round(now?.totalTime ?? 0),
        speed: animation.timeScale,
        slots: object.numChildren
      };
      return told;
    }
    if (is(object, 'egret.MovieClip')) {
      const texture = object.$getRenderNode?.()?.image;
      return {
        ...told,
        frames: { at: object.currentFrame, of: object.totalFrames, playing: object.isPlaying, drawn: Boolean(texture) }
      };
    }
    if (is(object, 'eui.Component') || is(object, 'eui.Group')) {
      for (const name of ['selected', 'value', 'minimum', 'maximum', 'selectedIndex', 'enabled', 'label'])
        if (object[name] !== undefined && !(name === 'enabled' && object[name]) && typeof object[name] !== 'object')
          told[name] = object[name];
      if (object.layout && classOf(object.layout) !== 'eui.BasicLayout')
        told.layout = classOf(object.layout).replace(/^eui\./, '');
      if (is(object, 'eui.DataGroup')) told.rows = object.dataProvider?.length ?? 0;
      if (object.scrollEnabled || is(object, 'eui.Scroller')) {
        const view = object.viewport ?? object;
        told.scroll = [view.scrollH, view.scrollV, view.contentWidth, view.contentHeight].map(round);
      }
    }
    if (object.numParticles !== undefined && object.emissionRate !== undefined)
      told.particles = { now: object.numParticles, every: object.emissionRate };
    // A map has a thousand tiles and more, in one holder for those that stand still and one for the others. How many
    // there are says enough, and leaves room for what lies on the map.
    if (is(object, 'tiled.TMXLayer'))
      return { ...told, tiles: object.$children.reduce((sum, holder) => sum + (holder.numChildren ?? 0), 0) };
    const children = (object.$children ?? []).map(child => describe(child)).filter(Boolean);
    if (children.length) told.children = children;
    return told;
  }
  // The stage itself refuses most properties with a warning.
  const tree = {
      class: 'egret.Stage',
      n: nodes.push(stage) - 1,
      at: [0, 0, stage.stageWidth, stage.stageHeight],
      children: stage.$children.map(child => describe(child)).filter(Boolean)
    },
    box = document.querySelector('.egret-player canvas').getBoundingClientRect();
  return {
    stage: [stage.stageWidth, stage.stageHeight],
    view: [box.left, box.top, box.width, box.height],
    objects: nodes.length,
    ...(nodes.length >= 4000 && { cut: true }),
    tree
  };
}

/** The same as lines of text, for people and agents to read. What an object says once is not said again below it. */
export function outline({ stage, tree, cut }) {
  const lines = [`stage ${stage.join('x')}`];
  const pair = value => (Array.isArray(value) ? value.join(' ') : value);
  (function write(node, indent) {
    const says = [];
    const { class: kind, id, name, skin, at } = node;
    says.push(kind + (id ? ` #${id}` : name ? ` "${name}"` : '') + (skin && skin !== kind ? ` <${skin}>` : ''));
    says.push(`${at[0]},${at[1]} ${at[2]}x${at[3]}`);
    if (node.text !== undefined) says.push(JSON.stringify(node.text));
    if (node.font) {
      const { size, color, bold, italic, stroke, align, valign, lineSpacing } = node.font;
      says.push(
        [
          size,
          color,
          bold && 'bold',
          italic && 'italic',
          stroke && `stroke ${stroke.join(' ')}`,
          align,
          valign,
          lineSpacing && `line+${lineSpacing}`
        ]
          .filter(Boolean)
          .join(' ')
      );
      if (node.textSize[2] > 1) says.push(`${node.textSize[2]} lines`);
    }
    if (node.runs) says.push('runs ' + JSON.stringify(node.runs));
    if (node.bitmapFont) says.push(`bitmap font ${node.bitmapFont}`);
    if (node.picture) says.push(`picture ${node.picture}`);
    if (node.tiles) says.push(`${node.tiles} tiles`);
    if (node.grid) says.push(`grid ${node.grid.join(',')}`);
    if (node.fill) says.push(node.fill);
    if (node.rect)
      says.push(
        `rect ${node.rect.color}${node.rect.alpha === undefined ? '' : ' ' + node.rect.alpha}${node.rect.round ? ` round ${pair(node.rect.round)}` : ''}${node.rect.stroke ? ` stroke ${pair(node.rect.stroke)}` : ''}`
      );
    if (node.drawn) says.push(`drawn [${node.drawn.join('; ')}] at ${node.drawnAt.join(',')}`);
    if (node.bones)
      says.push(
        `bones ${node.bones.skeleton} ${node.bones.clip} ${node.bones.at}/${node.bones.of}s x${node.bones.speed}`
      );
    if (node.frames) says.push(`frame ${node.frames.at}/${node.frames.of}${node.frames.playing ? ' playing' : ''}`);
    if (node.particles) says.push(`${node.particles.now} particles, one every ${node.particles.every} ms`);
    for (const key of [
      'scale',
      'turned',
      'leans',
      'alpha',
      'blend',
      'tint',
      'mask',
      'window',
      'state',
      'layout',
      'rows',
      'selected',
      'value',
      'minimum',
      'maximum',
      'selectedIndex',
      'enabled',
      'label',
      'input'
    ])
      if (node[key] !== undefined && node[key] !== '') says.push(`${key} ${pair(node[key])}`);
    if (node.scroll) says.push(`scroll ${node.scroll[0]},${node.scroll[1]} of ${node.scroll[2]}x${node.scroll[3]}`);
    if (node.filters)
      says.push(
        node.filters
          .map(
            ({ kind, matrix, ...rest }) =>
              `${kind}(${
                matrix
                  ? matrix.join(' ')
                  : Object.entries(rest)
                      .map(([key, value]) => `${key} ${value}`)
                      .join(', ')
              })`
          )
          .join(' ')
      );
    if (node.cached) says.push('cached');
    if (node.moving) says.push('moving ' + node.moving.map(one => `${one.ms}ms${one.loop ? ' loop' : ''}`).join(', '));
    if (node.hears) says.push(`hears ${node.hears.join(' ')}`);
    lines.push('  '.repeat(indent) + says.join(' | '));
    for (const child of node.children ?? []) write(child, indent + 1);
  })(tree, 0);
  if (cut) lines.push('(more objects than this list holds)');
  return lines.join('\n') + '\n';
}
