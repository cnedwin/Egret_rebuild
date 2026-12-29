// SPDX-License-Identifier: Apache-2.0
/**
 * Writes the scenes and prefabs of Cocos Creator 3.8 as skins of Egret 7: functions that put pictures, words and controls
 * in a box, and give back what a script or a finger has a use for. They read as if written by hand, and the game owns them
 * from then on.
 *
 * A node becomes one part, which stands where the engine last put the node. `y` goes down now, and a turn goes with the
 * clock. What Cocos shows or does in another way than Egret 7 comes from the tools of the new project, see `TOOLS`.
 *
 * What a part is called is settled when all is known that has a name. Until then code has a mark in that place, see `at`.
 */
import path from 'node:path';
import { valueText, wordOf } from '../../rewrite/tables.mjs';
import { KEYWORDS } from '../../rewrite/views.mjs';
import { below } from './nodes.mjs';

/**
 * What a skin takes from the rest of the new project, and the files that have it. These make a part, a box that may hold
 * others. What is not given is as in a new part of Cocos, and the box is as large as the node would be:
 *
 *   picture(ui, { …place, picture, slice, fill, fillStart, fillRange, fillCenter, gray, tint, blend })
 *   label(ui, { …place, text, size, lineHeight, color, bold, …, stroke, shadow, align, verticalAlign, overflow, wrap })
 *   rich(ui, { …place, text, size, lineHeight, color, align, verticalAlign })    where `text` has the marks of a `RichText`
 *   particles(ui, frame, { …place, picture, blend, …what is filled in for a `ParticleSystem2D`, under its names })
 *   armature(ui, cast, { …place, rig, clip, times, speed, tint, origin })     for an `ArmatureDisplay`: `.socket(bone)` holds
 *                                                                             what hangs on a bone
 *   tilemap(ui, frame, { …place, map, pivot })     for a `TiledMap`: `.layer(name)` has the tiles, the objects or the picture
 *                                                  of a layer, and holds what lies in it
 *   scroll(ui, frame, { …place, horizontal, vertical, inertia, brake, bounce, bounceSeconds, takes })     has `.content` to fill
 *   pages(ui, frame, { …place, vertical, seconds, threshold, flick, brake, bounce, bounceSeconds, takes })     for a `PageView`
 *
 * And these are for a part that is there:
 *
 *   face('button', { tint })                                the skin of a button: a picture as large as it, or none
 *   press(frame, button, { scale, colors, pictures, seconds, target })                     what it does under a finger
 *   meetTouches(root)                                       has a button with a skin of its own meet touches as one of Cocos
 *   scrollBar(area, handle, { vertical, hideSeconds })      moves a handle with what scrolls, and hides it after a time
 *   mask(box, { round: 64 }), mask(box, { picture: 'star', inverted: true }), mask(box)
 *   playClip(clips, clip, parts, options)
 */
const TOOLS = Object.entries({
  ...{ 'app/actors': 'rigOf', 'app/frame': 'cast clips frame', 'app/maps': 'mapOf', 'kit/armature': 'armature' },
  ...{ 'kit/clip': 'playClip ClipOptions', 'kit/label': 'label rich', 'kit/mask': 'mask' },
  ...{ 'kit/particles': 'fromPlist particles', 'kit/picture': 'picture', 'kit/scroll': 'scroll pages scrollBar' },
  ...{ 'kit/tilemap': 'tilemap', 'kit/touch': 'face meetTouches press', 'data/texts': 'TEXTS' }
}).flatMap(([file, names]) => names.split(' ').map(name => [name, `src/${file}`]));

/** What is filled in for the parts of the engine that a script may be built on. The first two tell which one it is. */
const BUILT_ON = Object.fromEntries(
  Object.entries({
    'cc.Toggle': 'isChecked checkMark checkEvents',
    'cc.Button':
      'clickEvents transition interactable normalColor hoverColor pressedColor disabledColor normalSprite hoverSprite pressedSprite disabledSprite duration zoomScale target',
    'cc.PageView':
      'autoPageTurningThreshold pageTurningSpeed pageEvents sizeMode direction scrollThreshold pageTurningEventTiming indicator',
    'cc.ScrollView':
      'content brake bounceDuration elastic inertia horizontal vertical cancelInnerEvents scrollEvents horizontalScrollBar verticalScrollBar',
    'cc.Sprite':
      'spriteFrame sizeMode type fillType fillCenter fillStart fillRange isTrimmedMode useGrayscale atlas color customMaterial srcBlendFactor dstBlendFactor',
    'cc.Label': 'string overflow'
  }).map(([type, names]) => [type, names.split(' ')])
);
/** The part of the engine that a part is, or is built on. */
const engineTypeOf = ({ type, script, props }) =>
  script ? Object.keys(BUILT_ON).find(one => BUILT_ON[one].slice(0, 2).every(name => name in props)) : type;
/** What the skins read, by itself or along with something else. */
const READ =
  /^cc\.(?:UITransform|UIOpacity|UISkew|Widget|Layout|Canvas|BlockInputEvents|Label(?:Outline|Shadow)?|PrefabLink|UIMeshRenderer|Animation|Mask|Graphics|Toggle(?:Container)?|Button|Slider|EditBox|ProgressBar|ScrollView|ScrollBar|PageView|Sprite|RichText|ParticleSystem2D|Tiled(?:Layer|ObjectGroup))$/;
const ARMATURE = 'dragonBones.ArmatureDisplay',
  MAP = 'cc.TiledMap',
  /** What shows the tiles of a layer. */
  TILES = 'cc.TiledLayer';
/** What nothing here does yet. Armatures and maps are in it for those whose files could not be taken over. */
const MISSING = {
  'sp.Skeleton': ['A Spine animation', '一段 Spine 动画'],
  [ARMATURE]: ['An animation of DragonBones', '一段龙骨动画'],
  [MAP]: ['A tiled map', '一张瓦片地图'],
  'cc.VideoPlayer': ['A video', '一段视频'],
  'cc.WebView': ['A web page', '一个网页'],
  'cc.MotionStreak': ['A trail', '一条拖尾'],
  'cc.ParticleSystem': ['A particle system in 3D', '一团 3D 粒子'],
  'cc.PageViewIndicator': ['A row of dots, one for each page', '一排翻页的圆点']
};
/** What only a script does something with. */
const FOR_SCRIPTS = /^cc\.(?:AudioSource|RigidBody2D|\w+(?:Collider|Joint)2D)$/;
/** What a finger can use. */
const CONTROL = /^cc\.(?:Button|Toggle|Slider|EditBox|ScrollView|PageView)$/;

/** The sides of a box, from the left and from the top: what is along them, and the marks of a `Widget` for them. */
const SIDES = [
  {
    ...{ near: 'left', far: 'right', middle: 'centerX', at: 'x', length: 'width' },
    ...{ marks: [8, 32, 16], offset: 'horizontalCenter' }
  },
  {
    ...{ near: 'top', far: 'bottom', middle: 'centerY', at: 'y', length: 'height' },
    ...{ marks: [1, 4, 2], offset: 'verticalCenter' }
  }
];
/** What of Cocos has a name of its own here, by its numbers. */
const FILLS = ['across', 'up', 'around'],
  ALIGNS = ['left', 'center', 'right'],
  LEVELS = ['top', 'middle', 'bottom'],
  OVERFLOWS = ['none', 'clamp', 'shrink', 'grow'],
  LAYOUTS = [undefined, 'row', 'column', 'grid'],
  LAYOUT_WORDS = { row: ['a row', '横排'], column: ['a column', '竖排'], grid: ['a grid', '格子'] },
  KEYBOARDS = { 1: 'email', 2: 'numeric', 3: 'tel', 4: 'url', 5: 'decimal' },
  ENTERS = { 1: 'done', 2: 'send', 3: 'search', 4: 'go', 5: 'next' },
  /** By the factors of what is drawn and of what is there. */
  BLENDS = { '2 1': 'add', '7 4': 'multiply', '7 0': 'multiply', '1 8': 'screen', '0 4': 'erase' },
  factorsOf = ({ srcBlendFactor = 2, dstBlendFactor = 4 }) => `${srcBlendFactor} ${dstBlendFactor}`;
/** A new particle system: what is as in it is not written. */
const PARTICLES = {
  ...{ duration: -1, emissionRate: 10, life: 1, lifeVar: 0, totalParticles: 150, angle: 90, angleVar: 20 },
  ...{ startSize: 50, startSizeVar: 0, endSize: 0, endSizeVar: 0 },
  ...{ startSpin: 0, startSpinVar: 0, endSpin: 0, endSpinVar: 0 },
  ...{ startColor: '#ffffff', startColorVar: '#00000000', endColor: '#ffffff00', endColorVar: '#00000000' },
  ...{ sourcePos: [0, 0], posVar: [0, 0], positionType: 0, emitterMode: 0, gravity: [0, 0], speed: 180, speedVar: 50 },
  ...{ tangentialAccel: 80, tangentialAccelVar: 0, radialAccel: 0, radialAccelVar: 0, rotationIsDir: false },
  ...{ startRadius: 0, startRadiusVar: 0, endRadius: 0, endRadiusVar: 0, rotatePerS: 0, rotatePerSVar: 0 },
  ...{ aspectRatio: 1, playOnLoad: true, autoRemoveOnFinish: false }
};
/** What a part has if nothing is said about it. */
const UNSAID = {
  ...{ rotation: '0', scale: '1', skew: '[0, 0]', alpha: '1' },
  ...{ visible: 'true', enabled: 'true', tint: '0xffffff' }
};

/* Code. */

/** Marks in code. The first stands before what another file has, and the others are around the keys of parts. */
const [TAKEN, ONE, MANY, END] = '\ue000\ue001\ue002\ue003';
/** The name of something that another file has. */
const use = name => TAKEN + name,
  /** The part with a key, and a list of parts. */
  at = key => ONE + key + END,
  /** The box with a key. What another skin gives back has it as its `root`. */
  boxAt = (key, its = key) => at(its) + (key.endsWith('|view') ? '.root' : ''),
  listOf = keys => MANY + keys.join('\t') + END,
  /** What pieces of code take from other files. */
  namesIn = texts => texts.flatMap(text => [...text.matchAll(/\ue000([\p{L}\p{N}_$]+)/gu)].map(([, name]) => name)),
  /** The parts that a piece of code means, each with the name that it is given there. */
  meantIn = text =>
    [...text.matchAll(/(?:([\p{L}_$][\p{L}\p{N}_$]*): )?([\ue001\ue002])([^\ue003]*)\ue003/gu)].map(
      ([, name, kind, keys]) => ({ name, isList: kind === MANY, keys: keys.split('\t') })
    );

const isWord = key => /^[\p{L}_$][\p{L}\p{Nd}_$]*$/u.test(key),
  isNear = (a, b) => Math.abs(a - b) < 0.002,
  upper = word => word[0].toUpperCase() + word.slice(1),
  quote = text => valueText(String(text)),
  number = (value, digits = 3) => String(+value.toFixed(digits) || 0),
  /** `#rrggbb` as a number. What stands after that is how much of it can be seen. */
  color = text => `0x${text.slice(1, 7)}`,
  entry = ([key, text]) => (text === key ? key : `${isWord(key) ? key : quote(key)}: ${text}`),
  object = options => (Object.keys(options).length ? `{ ${Object.entries(options).map(entry).join(', ')} }` : '{}'),
  /** What is left when what is not said, or said anyway, is taken out. */
  said = (options, usual = {}) =>
    Object.fromEntries(
      Object.entries(options).filter(([key, text]) => typeof text === 'string' && text !== usual[key])
    );
/** How much can be seen of something, by its opacity and by what stands after its colour. Nothing is said of all of it. */
function seen(opacity, shade) {
  const byte = shade.length > 7 ? Number.parseInt(shade.slice(7), 16) : 255;
  if (opacity === 255 && byte === 255) return undefined;
  if (opacity === 0 || byte === 0) return '0';
  return opacity === 255 || byte === 255
    ? `${number(Math.min(opacity, byte))} / 255`
    : number((opacity * byte) / 255 ** 2);
}
/** A name for a variable that none has yet. */
function claim(taken, wanted) {
  // `wordOf` puts `data` before digits.
  const word = /^data/i.test(wanted) ? wordOf(wanted) : wordOf(wanted).replace(/^data/, 'part');
  let made = word;
  for (let i = 2; taken.has(made); i++) made = `${word}${/\d$/.test(word) ? '_' : ''}${i}`;
  taken.add(made);
  return made;
}

/** The lists and objects in a line of code that are in no other one, with the commas between their parts. */
function listsIn(text) {
  const all = [],
    open = [];
  let isQuoted = false;
  for (let i = 0; i < text.length; i++) {
    const mark = text[i],
      list = all.at(-1);
    if (isQuoted) {
      if (mark === '\\') i++;
      else if (mark === "'") isQuoted = false;
    } else if (mark === "'") isQuoted = true;
    else if ('([{'.includes(mark)) {
      open.push(mark);
      if (mark !== '(' && open.filter(one => one !== '(').length === 1)
        all.push({ begin: i, commas: [], depth: open.length });
    } else if (')]}'.includes(mark)) {
      if (mark !== ')' && open.length === list?.depth) list.end ??= i;
      open.pop();
    } else if (mark === ',' && open.length === list?.depth && list.end === undefined) list.commas.push(i);
  }
  return all;
}
/** A line of code with its indent. If it is too long, what stands in its longest list goes on lines of its own. */
function wrapped(text, indent) {
  const pad = '  '.repeat(indent),
    fits = line => pad.length + line.length <= 118 && !line.includes('\n');
  if (fits(text)) return pad + text;
  const [list] = listsIn(text).sort((a, b) => b.end - b.begin - (a.end - a.begin));
  if (!list) return pad + text;
  const { begin, end, commas } = list,
    parts = [begin, ...commas].map(
      (at, i) => text.slice(at + 1, commas[i] ?? end).trim() + (i < commas.length ? ',' : '')
    ),
    lines = [''];
  for (const part of parts) {
    const isAlone = part.includes('=>') || !fits(`  ${part}`);
    if (lines.at(-1) && (isAlone || !fits(`  ${lines.at(-1)} ${part}`))) lines.push('');
    lines[lines.length - 1] += `${lines.at(-1) && ' '}${part}`;
    if (isAlone) lines.push('');
  }
  const inner = lines
    .filter(Boolean)
    .map(line => (line.includes('\n') ? `${pad}  ${line}` : wrapped(line, indent + 1)));
  return [pad + text.slice(0, begin + 1), ...inner, pad + text.slice(end)].join('\n');
}

/* Nodes. */

const partOf = (node, type) => node?.parts.find(part => part.enabled && engineTypeOf(part) === type),
  buttonIn = node => partOf(node, 'cc.Toggle') ?? partOf(node, 'cc.Button');
const isThere = (node, name) => node.name === name || node.children.some(child => isThere(child, name)),
  everyNode = (node, tell, above) => {
    tell(node, above);
    for (const child of node.children) everyNode(child, tell, node);
  };
/** A node as the game has it: without what the engine puts into it by itself, and with no side below 0. */
const bare = node => ({
  ...node,
  size: node.size.map(one => Math.max(0, one)),
  children: node.children
    .filter(one => one.name !== 'RICHTEXT_CHILD' && (one.children.length > 0 || !partOf(one, 'cc.Camera')))
    .map(bare)
});
/** What is drawn, by the cameras that see the layer of its node. */
const DRAWN =
  /^(?:cc\.(?:Sprite|Label|RichText|ParticleSystem2D|TiledLayer)|sp\.Skeleton|dragonBones\.ArmatureDisplay)$/;
/** The cameras that show a scene as it begins, from the first to the one that draws over all others. */
function camerasIn(node) {
  if (!node.active) return [];
  const { targetTexture, priority = 0, visibility = -1 } = partOf(node, 'cc.Camera')?.props ?? {},
    own = partOf(node, 'cc.Camera') && !targetTexture ? [{ path: node.path, priority, visibility }] : [];
  return [...own, ...node.children.flatMap(camerasIn)].sort((one, other) => one.priority - other.priority);
}
/**
 * Puts the canvases of a scene beside each other, as the screen has them: each stands in its middle, wherever it lies in the
 * tree, and one that a camera of a higher `priority` shows covers the others. What no camera sees is hidden.
 */
function setCanvases(root, cameras, tell) {
  const canvases = [],
    /** The camera that shows a node: `false` if that draws nothing, and nothing if no camera sees it. */
    cameraOf = ({ parts, layer }) =>
      parts.some(part => part.enabled && DRAWN.test(engineTypeOf(part))) &&
      cameras.findLast(one => one.visibility & layer),
    camerasOf = node => [cameraOf(node), ...node.children.flatMap(camerasOf)],
    take = (node, isShown) => {
      node.children = node.children.filter(one => {
        const isCanvas = typeof one.id === 'number' && partOf(one, 'cc.Canvas'),
          active = isShown && one.active;
        if (isCanvas) canvases.push(Object.assign(one, { active, pos: [0, 0, 0] }));
        else take(one, active);
        return !isCanvas;
      });
    },
    hide = node => {
      if (cameraOf(node) === undefined) {
        tell(node, 'No camera that is on sees it, so it is hidden', '开着的摄像机都看不见它，所以先藏起来');
        const isOff = !camerasOf(node).some(Boolean);
        Object.assign(
          node,
          isOff ? { active: false } : { parts: node.parts.filter(one => !DRAWN.test(engineTypeOf(one))) }
        );
      }
      if (node.active) node.children.forEach(hide);
    },
    priorityOf = canvas => {
      const seen = new Set(camerasOf(canvas).filter(Boolean)),
        { alignCanvasWithScreen, cameraComponent } = partOf(canvas, 'cc.Canvas').props,
        own = cameras.find(one => one.path === cameraComponent?.node);
      if (seen.size > 1)
        tell(
          canvas,
          'Several cameras show what it holds, each of them some layers. Here all of it is drawn in the order of the tree',
          '里面的东西由几台摄像机分层画，先后看摄像机；这里按节点的先后画'
        );
      if (alignCanvasWithScreen === false)
        tell(
          canvas,
          'With `alignCanvasWithScreen` off its camera does not go to its middle, and here it stands in the middle of the screen',
          '关掉了 `alignCanvasWithScreen`，摄像机不会对准它；这里先摆在屏幕正中'
        );
      // Its own camera shows most of it, or will as soon as there is something. Another one may show it all the same.
      return (seen.size && !seen.has(own) ? cameras.findLast(one => seen.has(one)) : own)?.priority ?? 0;
    };
  take(root, true);
  // Without a camera of its own, a scene is shown by one that code brings.
  if (cameras.length) canvases.forEach(hide);
  const levels = new Map(canvases.map(one => [one, priorityOf(one)]));
  root.children.unshift(...canvases.sort((one, other) => levels.get(one) - levels.get(other)));
  if (canvases.length > 1) Object.assign(root, { size: canvases[0].size, anchor: [0.5, 0.5] });
}
/** The nodes that a map has for the layers of its file, each with what is known of the layer. */
const layersIn = (node, { layers }) =>
  layers.flatMap(layer => {
    const child = node.children.find(one => one.name === layer.name);
    return child ? [[child, layer]] : [];
  });
/**
 * Has a map and its layers stand as Cocos has them once the map is read, whatever they were saved with: how large they are,
 * and which are seen, is in the file, and what groups of objects show is made anew. `map` is what is known of the file. In
 * Cocos no `UIOpacity` reaches tiles, so that of the map goes to all else in it.
 */
function setMap(node, map, tell) {
  const layers = layersIn(node, map),
    tiles = new Set(layers.filter(([, { type }]) => type === 'tilelayer').map(([child]) => child));
  if ([node, ...tiles].some(one => one.opacity !== 255) && map.layers.some(({ type }) => type === 'tilelayer'))
    tell(
      node,
      'In Cocos a `UIOpacity` on a map or on one of its layers leaves the tiles as they are, and so it does here',
      'Cocos 里，加在地图或图层上的 `UIOpacity` 对图块不起作用，这里也一样，图块照常显示'
    );
  for (const child of node.children) child.opacity = tiles.has(child) ? 255 : (child.opacity * node.opacity) / 255;
  for (const [child, { type, visible, size }] of layers) {
    const isTiles = type === 'tilelayer';
    Object.assign(child, { active: visible !== false, size, anchor: isTiles ? node.anchor : [0.5, 0.5] });
    if (isTiles && !child.parts.some(part => part.type === TILES))
      child.parts = [...child.parts, { type: TILES, enabled: true, props: {} }];
    if (type === 'objectgroup') child.children = child.children.filter(one => !/^(?:img|text)\d+$/.test(one.name));
  }
  // It reads its file even while it is switched off.
  const parts = node.parts.map(part => (part.type === MAP ? { ...part, enabled: true } : part));
  Object.assign(node, { size: map.size, opacity: 255, parts });
}
/**
 * Gives the picture of a `ProgressBar` the length that it has as soon as the bar is there, whatever it was saved with: it grows
 * from one end of the whole length. What is filled by a share gets that instead, and Cocos does nothing where the two do not go
 * together.
 */
function setBar({ mode, reverse, totalLength, progress, barSprite }, { nodes }) {
  const bar = nodes.get(barSprite?.node),
    sprite = partOf(bar, 'cc.Sprite'),
    length = totalLength * progress;
  if (!sprite || (mode === 2) !== (sprite.props.type === 3)) return;
  if (mode === 2) {
    const props = { ...sprite.props, fillRange: reverse ? -length : length };
    bar.parts = bar.parts.map(part => (part === sprite ? { ...part, props } : part));
    return;
  }
  const anchor = [0.5, 0.5].with(mode, Number(reverse)),
    whole = bar.size.with(mode, totalLength);
  bar.pos = bar.pos.map((one, i) => (i < 2 ? one + whole[i] * (anchor[i] - bar.anchor[i]) : one));
  Object.assign(bar, { anchor, size: bar.size.with(mode, length) });
}
/**
 * Gives the first and the last page of a `PageView` the room beside them that brings them to its middle, as Cocos does where
 * pages keep their own sizes.
 */
function setPages({ sizeMode, direction: side, content }, { nodes, above }) {
  const holder = nodes.get(content?.node),
    layout = partOf(holder, 'cc.Layout');
  if (sizeMode !== 1 || !layout || !holder.children.length) return;
  const [near, far] = [0, -1].map(i => (above.get(holder).size[side] - holder.children.at(i).size[side]) / 2),
    props = {
      ...layout.props,
      ...(side ? { paddingTop: near, paddingBottom: far } : { paddingLeft: near, paddingRight: far })
    };
  holder.parts = holder.parts.map(part => (part === layout ? { ...part, props } : part));
}
const isRef = value => value !== null && typeof value === 'object' && 'node' in value && !('method' in value);
/** What of the scene is named in something that was filled in. */
const refsIn = value =>
  value === null || typeof value !== 'object' ? [] : isRef(value) ? [value] : Object.values(value).flatMap(refsIn);

/** What is turned around a line in the screen is seen from the side, and only looks smaller. */
const scaleOf = ({ scale, euler, parts }) =>
  parts.some(one => one.type === 'cc.UIMeshRenderer')
    ? scale.slice(0, 2)
    : [scale[0] * Math.cos((euler[1] * Math.PI) / 180), scale[1] * Math.cos((euler[0] * Math.PI) / 180)];
/** By how much a node leans, if it does. */
const leanOf = node => partOf(node, 'cc.UISkew')?.props.skew.some(Boolean) && partOf(node, 'cc.UISkew').props;
/** How a node is scaled and turned, and how it leans, as options. */
function turnOf(node, by = 1) {
  const { skew: [x, y] = [0, 0], rotational } = leanOf(node) || {},
    // Its sides get longer as they lean, unless they only turn.
    [across, down] = scaleOf(node).map((one, i) =>
      number((one * by) / (rotational ? 1 : Math.cos(([y, x][i] * Math.PI) / 180)), 5)
    );
  return {
    ...{ scale: across === down ? across : `[${across}, ${down}]`, rotation: number(-node.euler[2] % 360) },
    skew: `[${number(x)}, ${number(-y)}]`
  };
}
/** Whether a node is as large as it says, and stands straight. `by` is what its part is scaled by besides. */
const isPlain = (node, by = 1) =>
  node.euler[2] % 360 === 0 && scaleOf(node).every(one => isNear(Math.abs(one * by), 1));
/**
 * Where a node of a size stands in its box along both sides, with `y` downwards: its point, and the middle, the near edge and
 * the length of the room that the part takes which shows it. That may be higher, stand further `down` and be drawn at a scale
 * of its own, and has the point of the node at `pin`, which is `pivot` as shares of its size.
 */
function standOf(node, { size, tall = size[1], down = 0, scale: by = 1 }, box) {
  const scale = scaleOf(node),
    share = [node.anchor[0], 1 - node.anchor[1]],
    point = [box.anchor[0] * box.size[0] + node.pos[0], (1 - box.anchor[1]) * box.size[1] - node.pos[1]],
    turn = (-node.euler[2] * Math.PI) / 180,
    off = size.map((length, i) => (0.5 - share[i]) * length + (i ? down : 0)),
    [x, y] = off.map((one, i) => one * scale[i]),
    [cos, sin] = [Math.cos(turn), Math.sin(turn)],
    middle = [point[0] + x * cos - y * sin, point[1] + x * sin + y * cos],
    own = [size[0], tall],
    [wide, high] = own.map((one, i) => Math.abs(one * scale[i])),
    length = [wide * Math.abs(cos) + high * Math.abs(sin), wide * Math.abs(sin) + high * Math.abs(cos)];
  return {
    ...{ share, point, middle, length, start: middle.map((one, i) => one - length[i] / 2) },
    pin: own.map((one, i) => (one / 2 - off[i]) / by),
    pivot: own.map((one, i) => (one ? 0.5 - off[i] / one : share[i]))
  };
}

/**
 * What a `Widget` says of a side, as options, or nothing if it lets go of that side. `more` is added to how far a part stands
 * from the near edge, from the far one and from the middle, and `room` is the length of the side.
 */
function heldBy({ props }, { near, far, middle, length, marks, offset }, more = [0, 0, 0], room = 1) {
  const of = (prop, n, way = 1) => {
      if (!(props.alignFlags & marks[n])) return undefined;
      if (props[`isAbs${upper(prop)}`] !== false) return number(props[prop] * way + more[n]);
      // The middle goes by shares of half of the side, and the edges by shares of all of it.
      return `'${number((props[prop] * way + more[n] / room) * (n === 2 ? 200 : 100))}%'`;
    },
    middleAt = of(offset, 2, middle === 'centerY' ? -1 : 1),
    [nearAt, farAt] = [of(near, 0), of(far, 1)];
  if (middleAt !== undefined) return { [middle]: middleAt };
  if (nearAt === '0' && farAt === '0') return { [length]: "'100%'" };
  return nearAt === undefined && farAt === undefined ? undefined : said({ [near]: nearAt, [far]: farAt });
}

/** The scripts of a node, and what was filled in for them that is not for the part of the engine that they are built on. */
const scriptsOf = node =>
  node.parts
    .filter(part => part.script)
    .map(part => {
      const type = engineTypeOf(part),
        base = { 'cc.Toggle': 'cc.Button', 'cc.PageView': 'cc.ScrollView' }[type],
        known = [...(BUILT_ON[type] ?? []), ...(BUILT_ON[base] ?? [])];
      return { part, props: Object.fromEntries(Object.entries(part.props).filter(([name]) => !known.includes(name))) };
    });

/* The code of a skin. */

/** A part and all that are in it, in the order in which they are made. */
const inOrder = item => [item, ...(item.inside?.parts ?? []).flatMap(inOrder), ...item.parts.flatMap(inOrder)];

/**
 * Writes the parts of a skin, what is done with them at the end, and what the skin gives back. `special` has the code for
 * what is more than a part, `called` the names that scripts have for parts, and `find` where to get what another skin
 * shows. `hint` is said where a row does not do all that Cocos did, and `lost` hears of keys that nothing here has.
 */
function codeOf({ top, items, tail, back, special, called, taken, find, hint, lost, trace }) {
  const lines = [],
    all = items.flatMap(inOrder),
    refs = new Map([[top, 'root']]),
    /** What loops have made, by the keys of what is in it. */
    kept = [];
  let isHinted = false;

  const resolve = text =>
      text
        .replaceAll(TAKEN, '')
        .replace(/(?:([\p{L}_$][\p{L}\p{N}_$]*): )?([\ue001\ue002])([^\ue003]*)\ue003/gu, (_, name, kind, keys) => {
          const code = kind === MANY ? partsAt(keys.split('\t')) : partAt(keys);
          return name === undefined || name === code ? code : `${name}: ${code}`;
        })
        // What plays a clip is there for sure, also in a list.
        .replace(/('': \[?[\p{L}\p{N}_$]+\[\d+\])\??/gu, '$1!'),
    partAt = key => {
      if (special.has(key)) return resolve(special.get(key));
      if (refs.has(key)) return refs.get(key);
      const { view, name } = find(key) ?? {};
      if (name && refs.has(view)) return `${refs.get(view)}${refs.get(view).endsWith(']') ? '?' : ''}.${name}`;
      lost(key);
      return 'undefined';
    },
    partsAt = keys => {
      const parts = [];
      for (let i = 0; i < keys.length; ) {
        const run = kept.find(one => one.keys.every((key, n) => key === keys[i + n]));
        if (run?.keys.length === keys.length) return run.text;
        parts.push(run ? `...${run.text}` : partAt(keys[i]));
        i += run?.keys.length ?? 1;
      }
      return `[${parts.join(', ')}]`;
    };

  /** The parts that are meant somewhere, which need a name, and what is taken from other files. */
  const wanted = new Set(),
    used = new Set(),
    want = text => {
      for (const name of namesIn([text])) used.add(name);
      for (const key of meantIn(text).flatMap(one => one.keys)) {
        if (wanted.has(key)) continue;
        wanted.add(key);
        want(special.get(key) ?? at(find(key)?.view ?? key));
      }
    };
  for (const text of [...tail, ...back.map(one => one.text)]) want(text);
  for (const { make, under = '', options, first, after, inside } of all)
    for (const text of [
      ...[make, under, ...Object.values(options), ...first, ...after],
      ...[...(inside?.first ?? []), inside?.back ?? '']
    ])
      want(text);
  for (const name of used) taken.add(name);
  const names = new Map(
    [...called].filter(([key]) => all.some(one => one.key === key)).map(([key, name]) => [key, claim(taken, name)])
  );

  /** Writes the code of a function in the skin. Nothing outside of it can see what has a name in there. */
  function within(items, tell) {
    const before = new Set(taken),
      told = tell();
    for (const one of taken) if (!before.has(one)) taken.delete(one);
    for (const { key } of items) refs.delete(key);
    return told;
  }
  function write(item, parent, indent, lines) {
    const { key, name: usual, make, note, first, parts, after, aside, inside, under } = item,
      isNamed = trace || aside.length + first.length + parts.length + after.length > 0 || wanted.has(key),
      name = isNamed ? (names.get(key) ?? claim(taken, usual)) : undefined,
      options = { in: under ? resolve(under) : parent, ...item.options };
    if (name) refs.set(key, name);
    if (inside) {
      const inner = [];
      within(inside.parts.flatMap(inOrder), () => {
        for (const text of inside.first ?? []) inner.push(wrapped(resolve(text), indent + 2));
        writeAll(inside.parts, 'root', indent + 2, inner);
        inner.push(wrapped(resolve(inside.back), indent + 2));
      });
      options.skin = `(ui, root) => {\n${inner.join('\n')}\n${'  '.repeat(indent + 1)}}`;
    }
    const tell = text => lines.push(wrapped(resolve(text), indent));
    if (note) lines.push(`${'  '.repeat(indent)}// ${note}`);
    tell(`${name ? `const ${name} = ` : ''}${make}${object(options)});`);
    first.forEach(tell);
    writeAll(parts, name, indent, lines);
    after.forEach(tell);
    if (trace) tell(`ui.trace?.(${name}, ${quote(key)}, root);`);
  }
  function writeAll(list, parent, indent, lines) {
    const alone = [],
      pad = '  '.repeat(indent);
    for (const group of trace ? list.map(one => [one]) : grouped(list)) {
      const table = tableOf(group);
      if (table) writeMany(table, parent, indent, lines);
      else for (const one of group) write(one, parent, indent, lines);
      if (!table) alone.push(...group);
    }
    const moves = alone.flatMap(({ key, aside }) => aside.map(text => ({ key, text })));
    for (const [text, group] of Map.groupBy(moves, one => one.text)) {
      const parts = group.map(one => resolve(boxAt(one.key)));
      if (!isHinted) lines.push(`${pad}// ${hint}`);
      isHinted = true;
      lines.push(`${pad}${parts.length > 1 ? `for (const one of [${parts.join(', ')}]) one` : parts[0]}.${text};`);
    }
  }

  /* Parts that stand side by side and are alike, as a loop over a table of what is different in them. */

  /** The parts that something means one by one. A clip can do without a part, so it takes one of a list as well. */
  const singles = new Set(
      [...tail, ...back.map(one => one.text), ...special.values()]
        .filter(text => !/playClip\(|^const /.test(text))
        .flatMap(meantIn)
        .flatMap(one => (one.isList ? [] : one.keys))
    ),
    lists = back.flatMap(({ name, text }) =>
      meantIn(text)
        .filter(one => one.isList)
        .map(one => ({ name: one.name ?? name, keys: one.keys }))
    ),
    /** Whether these stand in a list one after the other, forwards or backwards. */
    isRun = (keys, list) =>
      [keys, keys.toReversed()].some(run => run.every((key, i) => list[list.indexOf(run[0]) + i] === key));
  /** What has to be the same in parts for one loop to make them. */
  function shapeOf(item, base = item.node.path) {
    const own = text => text.replaceAll(new RegExp(`(?<=[\ue001\ue002\t])${RegExp.escape(base)}`, 'g'), '');
    return JSON.stringify([
      ...[item.make, item.aside, item.note, item.under && own(item.under), wanted.has(item.key)],
      ...[item.first.map(own), item.after.map(own), Object.keys(item.options).filter(key => !(key in UNSAID))],
      item.inside && [own(item.inside.back), ...item.inside.parts.map(one => shapeOf(one, base))],
      item.parts.map(one => shapeOf(one, base))
    ]);
  }
  function grouped(list) {
    const groups = [];
    for (const item of list)
      if (groups.length && shapeOf(groups.at(-1)[0]) === shapeOf(item)) groups.at(-1).push(item);
      else groups.push([item]);
    return groups;
  }
  /** What is different from one to the next, with a row for each. Nothing, if it is better to write one after the other. */
  function tableOf(group) {
    const items = group.map(inOrder),
      rows = items.map(all => all.map(one => ({ ...one.options })));
    if (items[0].length < ({ 1: Infinity, 2: 3 }[group.length] ?? 1)) return undefined;
    for (const nth of rows[0].keys())
      for (const [key, value] of Object.entries(UNSAID))
        if (rows.some(row => key in row[nth])) for (const row of rows) row[nth][key] ??= value;
    const columns = rows[0].flatMap((options, nth) =>
        Object.keys(options)
          .filter(key => rows.some(row => row[nth][key] !== options[key]))
          .map(key => ({ nth, key }))
      ),
      used = [...items[0].keys()].filter(nth => wanted.has(items[0][nth].key)),
      keysAt = nth => items.map(all => all[nth].key),
      isKept = nth =>
        !keysAt(nth).some(key => singles.has(key)) &&
        lists.every(({ keys }) => !keys.some(key => keysAt(nth).includes(key)) || isRun(keysAt(nth), keys));
    return columns.length <= 6 && used.every(isKept) ? { items, rows, columns, used, keysAt } : undefined;
  }
  function writeMany({ items, rows, columns, used, keysAt }, parent, indent, lines) {
    const pad = '  '.repeat(indent),
      plain = word => word.replace(/[\d_-]+$/, '') || 'part',
      known = lists.find(({ keys }) => used.some(nth => keysAt(nth).join() === keys.join()))?.name,
      word = claim(taken, known ?? `${plain(items[0][0].name).replace(/s$/, '')}s`),
      inner = [];
    let nth = -1;
    const like = item => {
        const own = ++nth,
          changed = columns.filter(one => one.nth === own).map(({ key, name }) => [key, name]);
        return {
          ...{ ...item, name: plain(item.name), options: { ...rows[0][own], ...Object.fromEntries(changed) } },
          inside: item.inside && { ...item.inside, parts: item.inside.parts.map(like) },
          parts: item.parts.map(like)
        };
      },
      names = within(items.flat(), () => {
        for (const column of columns) {
          const usual = column.key === 'picture' ? 'art' : column.key;
          column.name = claim(taken, taken.has(usual) ? `${plain(items[0][column.nth].name)}-${usual}` : usual);
        }
        writeAll([like(items[0][0])], parent, indent + 1, inner);
        return used.map(nth => refs.get(items[0][nth].key));
      }),
      start = `${pad}  const ${names[0]} = `;
    // The last part is given back at once if it is the only one.
    if (names.length === 1 && inner.at(-1).startsWith(start))
      inner.push(`${pad}  return ${inner.pop().slice(start.length)}`);
    else if (names.length) inner.push(`${pad}  return ${names.length > 1 ? `{ ${names.join(', ')} }` : names[0]};`);

    const cells = rows.map(row => columns.map(({ nth, key }) => row[nth][key])),
      isWide = columns.length > 1,
      table = resolve(cells.map(one => (isWide ? `[${one.join(', ')}]` : one[0])).join(', ')),
      args = isWide ? `[${columns.map(one => one.name).join(', ')}]` : columns[0]?.name,
      made = columns.length
        ? `([${table}] as const).map(${isWide ? `(${args})` : args} =>`
        : `Array.from({ length: ${items.length} }, () =>`,
      loop = columns.length
        ? `for (const ${args} of [${table}] as const)`
        : `for (let i = 0; i < ${items.length}; i++)`,
      head = used.length ? `const ${word} = ${made}` : loop,
      [end, last] = used.length ? [')', `\n${pad});`] : ['', ';'],
      only =
        inner.length === 1 &&
        !/=> \{\n/.test(inner[0]) &&
        inner[0].replace(/^ *(?:return )?|;$/g, '').replace(/\n */g, ' ');
    if (!only) lines.push(`${wrapped(head, indent)} {`, ...inner, `${pad}}${end && `${end};`}`);
    else if (`${pad}${head} ${only}${end};`.length <= 118) lines.push(`${pad}${head} ${only}${end};`);
    else lines.push(wrapped(head, indent), `${wrapped(only, indent + 1)}${last}`);

    if (!used.length) taken.delete(word);
    const isAlone = names.length === 1;
    for (const [n, nth] of used.entries()) {
      const text = isAlone ? word : `${word}.map(one => one.${names[n]})`;
      kept.push(
        { keys: keysAt(nth), text },
        { keys: keysAt(nth).toReversed(), text: `${isAlone ? `[...${word}]` : text}.reverse()` }
      );
      for (const [i, key] of keysAt(nth).entries())
        refs.set(key, isAlone ? `${word}[${i}]` : `${word}[${i}]?.${names[n]}`);
    }
  }

  writeAll(items, 'root', 1, lines);
  for (const text of tail) lines.push(wrapped(resolve(text), 1));
  const entries = new Map();
  for (const { name, text } of back) {
    const code = resolve(text),
      wanted = name ?? (isWord(code) ? code : wordOf(code.replace(/^.*\./, '')));
    let key = wanted;
    // What a view calls its `root` is the box of the skin.
    for (let i = 2; entries.has(key) || (key === 'root' && code !== key); i++) key = `${wanted}${i}`;
    entries.set(key, { text, code });
  }
  if (entries.size)
    lines.push(wrapped(`return ${object(Object.fromEntries([...entries].map(([key, { code }]) => [key, code])))};`, 1));
  return { lines, entries, refs, used };
}

/* Prefabs in other files. */

/**
 * The nodes of a tree by their paths, and the one above each. `holders` has for what a prefab brought into the file the
 * node where that prefab begins: the outermost one, if they stand in each other.
 */
function placesIn({ root }, files) {
  const nodes = new Map(),
    above = new Map(),
    holders = new Map();
  everyNode(root, (node, parent) => {
    // What came with a prefab has an id that begins with that of the node around it, and not a number of this file.
    const holder = typeof node.id === 'string' ? holders.get(parent) : parent && files.has(node.prefab) && node;
    nodes.set(node.path, node);
    above.set(node, parent);
    if (holder) holders.set(node, holder);
  });
  return { nodes, above, holders };
}
/** Something that was filled in, as text. The paths in it that begin with that of one node begin with that of another. */
const textIn = (value, from, to) =>
  JSON.stringify(value).replaceAll(...[from, to].map(node => `"node":${JSON.stringify(node.path).slice(0, -1)}`));
const standIn = ({ active, pos, scale, euler, size, anchor, opacity }) => ({
  ...{ active, pos, scale, euler, size, anchor, opacity }
});
/**
 * A prefab as it stands in another file: with what is different there, in its own paths, and with the nodes that were
 * added to it. Nothing, if the two do not hold the same nodes.
 */
function fitted(node, source) {
  const added = [],
    fit = (one, its) => {
      const own = one.children.filter(child => typeof child.id === 'string'),
        namesOf = nodes => JSON.stringify(nodes.map(child => child.name)),
        facts = { ...standIn(one), parts: one.parts };
      added.push(...one.children.filter(child => !own.includes(child)));
      if (namesOf(own) !== namesOf(its.children)) return undefined;
      const children = own.map((child, i) => fit(child, its.children[i]));
      return children.includes(undefined)
        ? undefined
        : { ...its, ...JSON.parse(textIn(facts, node, source.root)), children };
    },
    root = fit(node, source.root);
  return root && { tree: { ...source, root }, added };
}
/** What `set` changes in every part. */
const PLACE = new Set([
  ...SIDES.flatMap(one => [one.near, one.far, one.middle, one.at, one.length]),
  ...['scale', 'anchor', 'pivot', 'rotation', 'skew', 'alpha', 'visible', 'solid', 'collapse']
]);
/** What has to be changed in the parts of a skin to have other ones, by their keys. Nothing, if it takes more than that. */
function changesBetween(then, now) {
  const [before, after] = [then, now].map(one => one.items.flatMap(inOrder)),
    rest = ({ tail, special, flow }, items) =>
      JSON.stringify([
        ...[tail, [...special], flow?.options],
        items.map(one => [one.key, one.make, one.aside, one.first, one.after, one.inside?.back])
      ]),
    faceIn = options => /^\W?face\(('(?:[^'\\]|\\.)*')(.*)$/.exec(options.skin) ?? [],
    canSet = (make, name) =>
      /^\W?tilemap\(/.test(make)
        ? PLACE.has(name) && name !== 'pivot'
        : PLACE.has(name) ||
          (/^\W?(?:picture|label|rich|ui\.(?:digits|button|toggle))\(/.test(make) && name !== 'skin'),
    changes = [];
  if (rest(then, before) !== rest(now, after)) return undefined;
  for (const [i, { key, make, options }] of after.entries()) {
    const old = before[i].options,
      changed = [...new Set([...Object.keys(old), ...Object.keys(options)])].filter(
        name => old[name] !== options[name]
      ),
      all = Object.fromEntries(changed.map(name => [name, options[name] ?? UNSAID[name] ?? 'undefined']));
    // Another picture on a button is an icon that it is given.
    if ('skin' in all && faceIn(old)[2] === faceIn(options)[2] && faceIn(options)[1]) {
      delete all.skin;
      all.icon = faceIn(options)[1];
    }
    if (!Object.keys(all).every(name => canSet(make, name))) return undefined;
    if (changed.length) changes.push({ key, options: all });
  }
  return changes;
}

/**
 * `trees` are what `readTree` gives, each with the name of its asset. `pictures`, `fonts`, `faces`, `sounds`, `actors` and
 * `maps` are what became of the assets, and `clips` the animations by their ids, with the file that each went to. `names`
 * tells for the file of a scene or a prefab which function shows it, and where that is. `sought` are the names of nodes that
 * steps ask for: their parts have these names too. With `trace` a skin tells of every part that it makes, by the path of
 * its node, and writes none of them as a loop.
 */
export function createCocosViews(options) {
  const { assets, pictures, fonts, faces, sounds, particles, actors = [], maps = new Map() } = options,
    { clips, say, freePlace, trace = false } = options,
    sought = new Set(options.sought),
    /** Keeps what has no counterpart here, with the nodes that it is about. */
    teller = told => (node, en, zh) => {
      const text = say(en, zh);
      told.set(text, (told.get(text) ?? new Set()).add(node.path || node.name));
    },
    /** What is known of the map that a part shows, or nothing if its file could not be taken over. */
    mapOf = props => maps.get(props?.tmxFile?.asset),
    trees = options.trees.map(tree => {
      const own = { ...tree, root: bare(tree.root), told: new Map() };
      everyNode(own.root, node => {
        const map = mapOf(node.parts.find(part => part.type === MAP)?.props);
        if (map) setMap(node, map, teller(own.told));
      });
      if (tree.kind === 'scene') setCanvases(own.root, camerasIn(tree.root), teller(own.told));
      return own;
    }),
    files = new Map(trees.map(tree => [tree.file, tree])),
    places = new Map(trees.map(tree => [tree, placesIn(tree, files)])),
    names = new Map(),
    problems = [],
    /** What a skin can take from other files, by the word that all of them have for it. */
    known = new Map(TOOLS.map(([name, file]) => [name, { name, file }])),
    clipWords = new Map(),
    words = new Set([...KEYWORDS, ...known.keys(), ...'ui root options one parts'.split(' ')]),
    baseOf = ({ file }) => path.posix.basename(file, path.posix.extname(file));
  for (const place of places.values())
    for (const node of place.nodes.values())
      for (const [type, set] of [
        ['cc.ProgressBar', setBar],
        ['cc.PageView', setPages]
      ])
        if (partOf(node, type)) set(partOf(node, type).props, place);
  for (const tree of trees) {
    const folders = path.posix
        .dirname(tree.file)
        .split('/')
        .filter(one => !/^(?:assets|resources|extensions|prefabs?)$/i.test(one)),
      base = baseOf(tree),
      isAlone = trees.every(one => one === tree || baseOf(one) !== base),
      own = {
        name: claim(words, `${isAlone ? base : tree.name}-skin`),
        file: freePlace(['src/skins', ...folders, base].join('/'))
      };
    names.set(tree.file, own);
    known.set(own.name, own);
  }
  for (const [id, { file }] of clips) {
    const word = wordOf(assets.at(id).name),
      name = KEYWORDS.includes(word) ? `${word}_` : word;
    clipWords.set(id, claim(words, name));
    known.set(clipWords.get(id), { name, file });
  }
  /** The animations of a node, of those that the project has. */
  const clipsOf = node => {
    const { clips: all = [], defaultClip } = partOf(node, 'cc.Animation')?.props ?? {};
    return [...new Set([...all, defaultClip].map(one => one?.asset))].filter(id => clips.has(id));
  };
  /** What a clip moves, by the ways to the nodes. What it makes come and go by the colour has a `shade` as well. */
  const tracksOf = id => {
    const { tracks, shaded } = clips.get(id);
    return Object.entries(tracks).map(([way, all]) => [way, shaded?.has(way) ? { ...all, shade: all.alpha } : all]);
  };

  /** Along which sides a file has made a prefab in it longer or shorter, by the files of the prefabs. */
  const stretched = new Map(trees.map(tree => [tree.file, [false, false]]));
  for (const { nodes, holders } of places.values())
    for (const node of nodes.values()) {
      if (holders.get(node) !== node) continue;
      const { file, root } = files.get(node.prefab);
      stretched.set(
        file,
        stretched.get(file).map((one, i) => one || !isNear(node.size[i], root.size[i]))
      );
    }

  /*
   * What prefabs have to give back for the files that they stand in: `way|part`, `way|` for the node itself, or `way|inside`
   * for what holds the things that are added to it, where a prefab begins.
   */

  const asked = new Map(trees.map(tree => [tree.file, new Set()])),
    /** The tracks that clips of such a file have for them, by their ways. */
    played = new Map(trees.map(tree => [tree.file, new Map()]));
  function ask(tree, place, part = '', tracks = undefined) {
    const { nodes, holders } = places.get(tree),
      holder = holders.get(nodes.get(place));
    if (!holder) return;
    const source = files.get(holder.prefab),
      way = place.slice(holder.path.length);
    asked.get(source.file).add(`${way}|${part}`);
    if (tracks) played.get(source.file).set(way, { ...played.get(source.file).get(way), ...tracks });
    ask(source, source.root.path + way, part, tracks);
  }
  /** What of a node that came with a prefab is not as it is there: where it stands, and the names of what was filled in. */
  function differenceIn(node, holder) {
    const source = files.get(holder.prefab),
      its = places.get(source).nodes.get(source.root.path + node.path.slice(holder.path.length));
    return {
      isElsewhere: !its || JSON.stringify(standIn(node)) !== JSON.stringify(standIn(its)),
      parts: node.parts.flatMap(part => {
        const old = its?.parts.find(one => one.type === part.type),
          isOther = name => textIn(part.props[name], holder, source.root) !== JSON.stringify(old?.props[name]),
          changed = Object.keys(part.props).filter(isOther);
        return changed.length || part.enabled !== old?.enabled ? [{ part, changed }] : [];
      })
    };
  }
  /** Whether a prefab that stands in a file begins with a node, which stands in another one there. */
  const isBeginning = (node, around) =>
    around && files.has(node.prefab) && (typeof node.id === 'number' || node.prefab !== around.prefab);
  for (const tree of trees) {
    const { nodes, above, holders } = places.get(tree);
    for (const node of nodes.values()) {
      const holder = holders.get(node),
        around = above.get(node),
        { isElsewhere, parts } = holder
          ? differenceIn(node, holder)
          : { parts: node.parts.map(part => ({ part, changed: Object.keys(part.props) })) };
      // What was added to a prefab goes into the part that it was added to: where that begins, into what fills its box.
      if (around && holders.get(around) !== holder) {
        ask(tree, around.path);
        if (isBeginning(around, above.get(around))) ask(tree, around.path, 'inside');
      }
      if (isElsewhere && node !== holder) ask(tree, node.path);
      for (const { part, changed } of parts) {
        ask(tree, node.path, part.type);
        for (const one of refsIn(changed.map(name => part.props[name]))) ask(tree, one.node, one.part);
      }
      if (!holder)
        for (const id of clipsOf(node))
          for (const [way, tracks] of tracksOf(id)) ask(tree, below(node, way)?.path, '', tracks);
    }
  }

  /** The character that a node shows, or nothing if its files could not be taken over. */
  const actorOf = ({ dragonAsset, dragonAtlasAsset, armatureName }) => {
      const [from, atlas] = [dragonAsset, dragonAtlasAsset].map(one => assets.at(one?.asset ?? '')?.file);
      return actors.find(
        one => atlas && one.from === from && one.armature === armatureName && one.atlases.includes(atlas)
      );
    },
    /** What a part shows that nothing here makes, in both languages. */
    missingIn = ({ type, props }) =>
      (type === ARMATURE && actorOf(props)) || (type === MAP && mapOf(props)) ? undefined : MISSING[type];

  /**
   * An asset as code has it. `shown` keeps which pictures, characters and maps a skin names. Of a character that `isLost` the
   * skeleton keeps its own name: that of another one in the same file would be taken for it.
   */
  function assetIn(id, shown, isLost = false) {
    const one = assets.at(id),
      found = pictures.get(id),
      actor = isLost ? undefined : actors.find(({ from }) => from === one?.file),
      map = maps.get(id);
    if (found) shown?.pictures.add(found.id);
    if (actor) shown?.actors.add(actor.id);
    if (map) shown?.maps.add(map.id);
    if (clipWords.has(id)) return use(clipWords.get(id));
    if (names.has(one?.file)) return use(names.get(one.file).name);
    return quote((found ?? actor ?? map)?.id ?? sounds.get(id) ?? one?.name ?? id);
  }
  /** Something that was filled in, as code, or nothing if nothing was. `keyOf` has the part that a node is in a skin. */
  function valueOf(value, { keyOf, shown, isLost } = {}) {
    if (value === null || value === undefined) return undefined;
    if (typeof value === 'string') return /^#[\da-f]{6}$/i.test(value) ? color(value) : quote(value);
    if (typeof value !== 'object') return valueText(typeof value === 'number' ? +value.toFixed(6) : value);
    if ('asset' in value) return assetIn(value.asset, shown, isLost);
    if ('method' in value) return quote(`${value.part}.${value.method}`);
    if (isRef(value)) return at(keyOf(value));
    if (Array.isArray(value) && value.length > 0 && value.every(isRef)) return listOf(value.map(keyOf));
    const all = Object.entries(value).map(([name, one]) => [name, valueOf(one, { keyOf, shown })]);
    if (all.every(([, text]) => text === undefined)) return undefined;
    return Array.isArray(value)
      ? `[${all.map(([, text]) => text ?? 'undefined').join(', ')}]`
      : object(said(Object.fromEntries(all)));
  }

  // What a script has the same everywhere is said once.
  const usual = new Set(),
    everywhere = Map.groupBy(
      [...places.values()].flatMap(({ nodes }) => [...nodes.values()].flatMap(scriptsOf)),
      one => one.part.type
    );
  for (const [type, all] of everywhere) {
    const [{ part, props }] = all;
    if (all.length < 3 || refsIn(props).length) continue;
    if (all.some(one => JSON.stringify(one.props) !== JSON.stringify(props))) continue;
    const text = valueOf(props)?.replaceAll(TAKEN, '');
    if (!text) continue;
    usual.add(type);
    problems.push({
      skin: part.script.file,
      text: say(
        `All ${all.length} parts of \`${type}\` have the same filled in, and the skins do not repeat it: ${text}`,
        `${all.length} 处 \`${type}\` 填的都一样，皮肤里不再重复写：${text}`
      )
    });
  }

  /**
   * What a scene or a prefab becomes: the parts in its box, and what more than parts there is to give, as code. `views` has
   * the prefabs in it that skins of their own show, by the paths of their nodes.
   */
  function partsOf(tree) {
    const { nodes, above } = places.get(tree) ?? placesIn(tree, files),
      isScene = tree.kind === 'scene',
      canvases = tree.root.children.filter(child => isScene && partOf(child, 'cc.Canvas')),
      top = canvases.length === 1 ? canvases[0] : tree.root,
      beside = canvases.length ? tree.root.children.filter(child => !canvases.includes(child)) : [],
      ways = new Set([...asked.get(tree.file)].map(one => one.replace(/\|[^|]*$/, ''))),
      refs = [...nodes.values()].flatMap(scriptsOf).flatMap(one => refsIn(one.props)),
      given = new Set(refs.map(one => one.node)),
      shown = { pictures: new Set(), fonts: new Set(), actors: new Set(), maps: new Set() },
      told = new Map(tree.told),
      tell = teller(told),
      /** The keys of what shows a node and is not the part that the node is, and those of its looks by its path. */
      layers = new Set(),
      looks = new Map(),
      /** The code for what is more than a part, by keys, and what is done once all parts are there. */
      special = new Map(),
      tail = [],
      views = new Map(),
      /** The words that no part can have for a name. */
      taken = new Set([...KEYWORDS, ...'ui root options one isOn share copies'.split(' ')]),
      /** The words for the names of groups, by the paths of what holds the switches of each. */
      choices = new Map(),
      /** The keys of what code has to have besides: both parts of a node that is two here, and marks that it has to show. */
      handed = new Set();

    /* What the nodes are for. */

    /** The bars of a `ProgressBar`, and the boxes in which a `ScrollView` moves something, by the paths of those nodes. */
    const bars = new Map(),
      areas = new Map(),
      /** Along which sides that goes, by the path of what is moved. */
      scrolled = new Map(),
      /** What a finger on a button makes larger or smaller. */
      pressed = new Set();
    for (const node of nodes.values()) {
      const bar = partOf(node, 'cc.ProgressBar')?.props,
        button = buttonIn(node)?.props,
        part = partOf(node, 'cc.PageView') ?? partOf(node, 'cc.ScrollView'),
        content = nodes.get(part?.props.content?.node);
      if (bar?.barSprite) bars.set(bar.barSprite.node, bar);
      if (button?.transition === 3) pressed.add(button.target?.node ?? node.path);
      if (!content || !above.get(content)) continue;
      const { direction, horizontal, vertical } = part.props;
      areas.set(above.get(content).path, { node, part, content });
      scrolled.set(
        content.path,
        engineTypeOf(part) === 'cc.PageView' ? [!direction, !!direction] : [horizontal, vertical]
      );
    }
    /** The bones on which something hangs, by the paths of these nodes. */
    const sockets = new Map();
    for (const node of nodes.values()) {
      const { props } = partOf(node, ARMATURE) ?? {},
        actor = props && actorOf(props);
      for (const { path: way, target } of actor ? (props.sockets ?? []) : []) {
        const bone = way.split('/').at(-1),
          hung = nodes.get(target?.node);
        if (!hung) continue;
        if (above.get(hung) === node && actor.bones.includes(bone)) sockets.set(hung.path, bone);
        else
          tell(
            hung,
            `It goes with the bone \`${bone}\` of \`${node.path}\` in the original, and code has to put it there`,
            `在原作里它跟着 \`${node.path}\` 的骨头 \`${bone}\` 走，这里要用代码把它放过去`
          );
      }
    }
    /** The tracks that clips have for the nodes, by the paths of these. */
    const moves = new Map(),
      addMoves = (place, tracks) => moves.set(place, { ...moves.get(place), ...tracks }),
      movesOf = node => moves.get(node.path) ?? {},
      changesLook = tracks => ['picture', 'text', 'tint'].some(name => name in tracks);
    for (const [way, tracks] of played.get(tree.file)) addMoves(top.path + way, tracks);
    for (const node of nodes.values())
      for (const id of clipsOf(node))
        for (const [way, tracks] of tracksOf(id)) addMoves(below(node, way)?.path, tracks);
    const wayOf = node => node.path.slice(top.path.length),
      /** A bar that gets longer and shorter, and is not filled by a share. */
      isBar = node => bars.get(node.path)?.mode < 2,
      isMoved = node => node.usedBy.some(one => one.clip) || moves.has(node.path) || pressed.has(node.path),
      /** Whether code may do something with a node: a script has it or a part of it, or stands on it. */
      isAsked = node => ways.has(wayOf(node)) || given.has(node.path) || node.parts.some(part => part.script),
      /** What nothing moves. */
      isFree = node => !isAsked(node) && !isMoved(node),
      /** Whether its picture may become another one. */
      isDressed = node => isAsked(node) || 'picture' in movesOf(node);

    /** Whether that is the node itself, and not only a part of it. */
    const isTaken = node =>
      asked.get(tree.file).has(`${wayOf(node)}|`) ||
      refs.some(one => one.node === node.path && !one.part) ||
      node.parts.some(part => part.script);

    /* How a node looks. */

    function pictureOf(node, id, isWhole = false) {
      const one = pictures.get(id),
        found = isWhole ? (one?.whole ?? one) : one;
      if (found) shown.pictures.add(found.id);
      else tell(node, `The project has no picture ${id}`, `工程里没有图 ${id}`);
      return found;
    }
    function spriteLook(node, { props }) {
      const { spriteFrame, type, sizeMode, isTrimmedMode, color: tint } = props,
        { fillType, fillStart, fillRange, fillCenter } = props,
        found = spriteFrame && pictureOf(node, spriteFrame.asset, type === 0 && !isTrimmedMode),
        factors = factorsOf(props),
        isOwnSize = found && isNear(found.width, node.size[0]) && isNear(found.height, node.size[1]);
      // Without a picture or without room there is nothing to see, until something changes that.
      if (!isDressed(node) && !isMoved(node) && !isBar(node) && (!found || node.size.includes(0))) return undefined;
      if (factors !== '2 4' && !BLENDS[factors])
        tell(node, `Nothing here mixes colours by the factors ${factors}`, `混合因子 ${factors} 没有对应的写法`);
      return {
        ...{ make: `${use('picture')}(ui, `, tint, size: node.size, isPicture: true },
        isOwnSize: isOwnSize && !(sizeMode === 0 && isDressed(node)),
        // Unless its size was filled in, it is as large as its picture.
        grows: Array(2).fill(sizeMode !== 0 && !isBar(node) && isDressed(node)),
        options: said({
          picture: found && quote(found.id),
          slice: type === 0 && found?.slice && !isOwnSize ? '[0, 0, 0, 0]' : undefined,
          fill: type === 2 ? "'repeat'" : type === 3 ? quote(FILLS[fillType]) : undefined,
          ...(type === 3 && {
            fillStart: fillStart ? number(fillStart) : undefined,
            fillRange: number(fillRange),
            fillCenter: fillType === 2 ? `[${fillCenter.map(one => number(one)).join(', ')}]` : undefined
          }),
          gray: props.useGrayscale ? 'true' : undefined,
          tint: /^#ffffff/.test(tint) ? undefined : color(tint),
          blend: BLENDS[factors] && quote(BLENDS[factors])
        })
      };
    }
    /** What a font is called, as code. One that is a file has the name of its slot, and without the file it is Arial. */
    function familyOf({ isSystemFontUsed, fontFamily, font }) {
      const family = isSystemFontUsed ? fontFamily : faces[assets.at(font?.asset ?? '')?.name];
      return family ? quote(family) : undefined;
    }
    /** Words in letters of a picture. Cocos goes by the size of the letters, and here a line is as high as its font says. */
    function digitsLook(node, { props }, font, lineHeight, count) {
      const { size, data } = fonts[font],
        scale = props.fontSize / size,
        tall =
          scale *
          (typeof data === 'string'
            ? +/lineHeight=(\d+)/.exec(data)[1]
            : Math.max(...Object.values(data.frames).map(one => one.sourceH))),
        [upTo, half] = [(tall - lineHeight) / 2, (tall - props.fontSize) / 2];
      shown.fonts.add(font);
      if (props.overflow === 1 || props.overflow === 2)
        tell(node, 'Nothing here cuts off or shrinks words of a bitmap font', '图片字要裁掉或自动缩小，没有对应的写法');
      return {
        ...{ make: 'ui.digits(', tint: props.color, isAlone: true, isOwnSize: true, scale },
        ...{ size: [node.size[0], count * lineHeight], tall: tall + (count - 1) * lineHeight, grows: [true, false] },
        down: [upTo, half, 2 * half - upTo][props.verticalAlign],
        options: said(
          {
            ...{ font: quote(font), text: quote(props.string), tint: color(props.color) },
            letterSpacing: number((props.spacingX ?? 0) / scale),
            ...(count > 1 && {
              ...{ align: quote(ALIGNS[props.horizontalAlign]), lineSpacing: number((lineHeight - tall) / scale) }
            })
          },
          { tint: '0xffffff', letterSpacing: '0', align: "'left'", lineSpacing: '0' }
        )
      };
    }
    function labelLook(node, { props }) {
      const { string, fontSize, overflow } = props,
        lineHeight = props.lineHeight || fontSize,
        count = string.split('\n').length,
        font = props.isSystemFontUsed ? undefined : assets.at(props.font?.asset ?? '')?.name;
      if (fonts[font]) return digitsLook(node, { props }, font, lineHeight, count);
      const factors = factorsOf(props);
      if (factors !== '2 4' && factors !== '1 4')
        tell(node, `Nothing here mixes words by the factors ${factors}`, `文字没有混合因子 ${factors} 的写法`);
      const outline =
          partOf(node, 'cc.LabelOutline')?.props ??
          (props.enableOutline && { color: props.outlineColor, width: props.outlineWidth }),
        shadow =
          partOf(node, 'cc.LabelShadow')?.props ??
          (props.enableShadow && { color: props.shadowColor, offset: props.shadowOffset, blur: props.shadowBlur }),
        isHeld = overflow === 1 || overflow === 2,
        rim = 2 * (outline?.width ?? 0),
        // Words that go on in the next line where the box ends were saved with the height of all lines.
        lines = overflow === 3 ? Math.max(count, Math.round(node.size[1] / lineHeight - 0.26)) : count,
        tall = (lines + 0.26) * lineHeight + rim,
        // Where each letter is kept by itself, Cocos has no such room above and below, and the lowest ones hang out of it.
        spare = props.cacheMode === 2 && !isHeld ? 0.26 * lineHeight : 0;
      return {
        ...{ make: `${use('label')}(ui, `, tint: props.color, isOwnSize: overflow === 0, isWords: true },
        tall: isHeld ? undefined : tall,
        size: [node.size[0], isHeld ? node.size[1] : tall - spare],
        down: spare && [spare / 2, 0, fontSize / 8 - spare / 2][props.verticalAlign],
        grows: [overflow === 0, !isHeld],
        options: said(
          {
            text: quote(string),
            ...{ size: number(fontSize), lineHeight: number(props.lineHeight), color: color(props.color) },
            ...{
              bold: String(!!props.isBold),
              italic: String(!!props.isItalic),
              underline: String(!!props.isUnderline)
            },
            ...(outline && {
              ...{ stroke: number(outline.width), strokeColor: color(outline.color) },
              strokeAlpha: seen(255, outline.color)
            }),
            shadow:
              shadow &&
              object(
                said({
                  ...{ color: color(shadow.color), alpha: seen(255, shadow.color) },
                  ...{ x: number(shadow.offset[0]), y: number(-shadow.offset[1]), blur: number(shadow.blur) }
                })
              ),
            // One line in a box that is as large as it has no side to stand on.
            align: overflow || count > 1 || isAsked(node) ? quote(ALIGNS[props.horizontalAlign]) : undefined,
            verticalAlign: quote(LEVELS[props.verticalAlign]),
            overflow: quote(OVERFLOWS[overflow]),
            wrap: isHeld ? String(props.enableWrapText) : undefined,
            fontFamily: familyOf(props),
            lit: factors === '1 4' ? 'true' : undefined
          },
          {
            ...{ size: '40', lineHeight: '40', color: '0xffffff', bold: 'false', italic: 'false', underline: 'false' },
            ...{ strokeColor: '0x000000', align: "'center'", verticalAlign: "'middle'", overflow: "'none'" },
            ...{ wrap: 'true', fontFamily: "'Arial'" }
          }
        )
      };
    }
    function richLook(node, { props }) {
      const { string, maxWidth, lineHeight, fontColor: tint = '#ffffff', imageAtlas } = props,
        lines = string.split(/\n|<br\s*\/>/).length,
        calls = [...string.matchAll(/<on\s+click\s*=\s*(["'])(.*?)\1/g)].map(([, , name]) => `\`${name}\``),
        // Its words name the pictures of its atlas. Here one goes by the name of its slot.
        moved = [...pictures].flatMap(([id, { id: slot }]) => {
          const name = id.startsWith(`${imageAtlas?.asset}@`) ? assets.at(id).name : slot;
          return name === slot ? [] : [`\`${name}\` → \`${slot}\``];
        });
      if (calls.length)
        tell(
          node,
          `A tap on its words calls ${[...new Set(calls)].join(', ')} in the scripts beside it. Here \`onLink\` hears of that`,
          `点它里面的字，会调用同一个节点上脚本的 ${[...new Set(calls)].join('、')}，这里要用 \`onLink\` 来接`
        );
      if (moved.length)
        tell(
          node,
          `The pictures that its words name have other names here: ${moved.join(', ')}`,
          `它的文字里用到的小图，在这里换了名字：${moved.join('、')}`
        );
      return {
        ...{ make: `${use('rich')}(ui, `, tint, isWords: true, grows: [maxWidth <= 0, true], isOwnSize: maxWidth <= 0 },
        size: [node.size[0], maxWidth > 0 ? node.size[1] : (lines + 0.26) * lineHeight],
        options: said(
          {
            ...{
              text: quote(string),
              size: number(props.fontSize),
              lineHeight: number(lineHeight),
              color: color(tint)
            },
            align: quote(ALIGNS[props.horizontalAlign]),
            verticalAlign: quote(LEVELS[props.verticalAlign ?? 0]),
            fontFamily: familyOf(props)
          },
          {
            ...{ size: '40', lineHeight: '40', color: '0xffffff', align: "'left'", verticalAlign: "'top'" },
            fontFamily: "'Arial'"
          }
        )
      };
    }
    function particleLook(node, { props }) {
      const { spriteFrame, file, custom, srcBlendFactor, dstBlendFactor } = props,
        // Unless `custom` is ticked, the file has the picture and nearly all of the numbers.
        plist = custom ? undefined : particles.get(file?.asset),
        frame = custom ? spriteFrame?.asset : plist?.picture,
        found = frame && pictureOf(node, frame),
        blend = plist ? undefined : BLENDS[`${srcBlendFactor} ${dstBlendFactor}`],
        own = Object.keys(PARTICLES).filter(
          name =>
            name in props &&
            valueText(props[name]) !== valueText(PARTICLES[name]) &&
            !(plist && !/^(?:aspectRatio|playOnLoad|autoRemoveOnFinish)$/.test(name))
        ),
        text = plist && `${use('TEXTS')}${isWord(plist.text) ? `.${plist.text}` : `[${quote(plist.text)}]`}!`,
        spread = plist && `...${use('fromPlist')}(${text})`,
        from = !custom && !plist && file && assets.at(file.asset)?.file;
      if (from) tell(node, `The particles that ${from} describes have to be made anew`, `${from} 里写的粒子要另外做`);
      return {
        ...{ make: `${use('particles')}(ui, ${use('frame')}, `, tint: '#ffffff', isAlone: true },
        ...{ size: [0, 0], grows: [false, false], isOwnSize: true },
        options: said({
          ...(spread && { [spread]: spread }),
          ...{ picture: found && quote(found.id), blend: blend && quote(blend) },
          ...Object.fromEntries(own.map(name => [name, valueText(props[name])]))
        })
      };
    }
    function armatureLook(node, { props }) {
      const actor = actorOf(props),
        { animationName: clip, playTimes, timeScale, color: tint, premultipliedAlpha } = props,
        hasClip = clip && clip in (actor?.sums.clips ?? {});
      if (!actor) return undefined;
      shown.actors.add(actor.id);
      if (clip && !hasClip)
        tell(
          node,
          `Its skeleton has no clip \`${clip}\`, so it stands still`,
          `它的骨架里没有动画 \`${clip}\`，所以不动`
        );
      if (premultipliedAlpha)
        tell(
          node,
          'Its pictures are marked as multiplied by their alpha already. Here they are drawn as any other, so look at their edges',
          '它的贴图标成“已经预乘过透明度”，这里按普通图片来画，请看一下边缘对不对'
        );
      return {
        ...{ make: `${use('armature')}(ui, ${use('cast')}, `, tint, size: node.size, grows: [false, false] },
        options: said(
          {
            rig: `${use('rigOf')}(${quote(actor.id)})`,
            ...(hasClip && { clip: quote(clip), times: number(playTimes) }),
            speed: number(timeScale),
            tint: color(tint),
            origin: isMiddle(node) ? undefined : pointIn(node)
          },
          { times: '-1', speed: '1', tint: '0xffffff' }
        )
      };
    }
    function mapLook(node, { props }) {
      const map = mapOf(props);
      if (!map) return undefined;
      shown.maps.add(map.id);
      return {
        ...{ make: `${use('tilemap')}(ui, ${use('frame')}, `, tint: '#ffffff', size: node.size, grows: [false, false] },
        ...{ isOwnSize: true, isPinned: !isMiddle(node) },
        options: said({
          map: `${use('mapOf')}(${quote(map.id)})`,
          pivot: isMiddle(node) ? undefined : pointIn(node)
        })
      };
    }
    const LOOKS = {
      ...{ 'cc.Sprite': spriteLook, 'cc.Label': labelLook, 'cc.RichText': richLook },
      ...{ 'cc.ParticleSystem2D': particleLook, [ARMATURE]: armatureLook, [MAP]: mapLook }
    };
    function lookOf(node) {
      const part = node.parts.find(one => LOOKS[engineTypeOf(one)]),
        material = part?.enabled && part.props.customMaterial;
      // The picture of a mask is not shown.
      if (!part || partOf(node, 'cc.Mask')?.props.type === 3) return undefined;
      // What is switched off does not hide what stands on it.
      if (!part.enabled && node.children.length > 0 && !isAsked(node)) return undefined;
      if (material)
        tell(
          node,
          `The material \`${assets.at(material.asset)?.name}\` has to be made anew`,
          `材质 \`${assets.at(material.asset)?.name}\` 要另外做`
        );
      const look = LOOKS[engineTypeOf(part)](node, part);
      if (!look) return undefined;
      const { tint, scale = 1, isAlone } = look,
        // A row and what holds no parts can not lie in another box with what they hold.
        isWhole = partOf(node, 'cc.Layout') || (isAlone && node.children.length > 0),
        moved = movesOf(node),
        isFading = partOf(node, 'cc.UIOpacity') && !('shade' in moved) && ('alpha' in moved || isAsked(node));
      return {
        ...{ ...look, isOff: !part.enabled, type: part.type },
        // How much its colour lets through stays, whatever becomes of the opacity of the node.
        shade: isFading && !isWhole ? seen(255, tint) : undefined,
        // The size of letters that are pictures is a scale, and the node has one besides that.
        isScaled: scale !== 1 && !isWhole && ('scaleX' in moved || isTaken(node))
      };
    }

    /* Where the nodes stand. */

    /** How long a node is to a `Layout`, which sees how that is scaled only where it is told to. */
    const spanOf = (node, i, { affectedByScale }) => node.size[i] * (affectedByScale ? Math.abs(scaleOf(node)[i]) : 1);
    /** Whether a `Layout` makes a node as long as what it holds, and code may have that come, go or grow. */
    const isLengthened = node =>
      partOf(node, 'cc.Layout')?.props.resizeMode === 1 && node.children.some(kid => isAsked(kid) || isLengthened(kid));
    /**
     * How a `Layout` places what a node holds, or nothing if all of that can stay where it stands: code has neither the node
     * nor anything in it, so nothing comes, goes or grows, and no side along which it places that is elastic. The only thing
     * in a node can grow without it, if the node does not grow with that. What `takesMore` is the beginning of a prefab to
     * which this file adds something: there its own skin has the layout.
     */
    function flowOf(node, isElastic, takesMore) {
      const { props } = partOf(node, 'cc.Layout') ?? {},
        layout = LAYOUTS[props?.layoutType];
      if (!layout) return undefined;
      const { resizeMode, startAxis, constraint, constraintNum, spacingX, spacingY } = props,
        kids = node.children,
        isGrid = layout === 'grid',
        // The side along which it places one after the other, and the one across.
        along = isGrid ? startAxis : layout === 'row' ? 0 : 1,
        isKnown =
          takesMore ||
          isAsked(node) ||
          isLengthened(node) ||
          scrolled.has(node.path) ||
          (resizeMode !== 1 && isElastic[along]);
      if (!isKnown && (kids.length === 1 || (kids.length > 0 && kids.every(kid => kid.active && !isAsked(kid)))))
        return undefined;
      const isBackwards =
          (layout !== 'column' && props.horizontalDirection === 1) ||
          (layout !== 'row' && props.verticalDirection === 0),
        isUneven = isGrid && kids.some(kid => kid.size.some((one, i) => !isNear(one, kids[0].size[i]))),
        [, en, zh] =
          [
            [isBackwards, 'begins at the right or at the bottom', '从右边或下边排起'],
            [resizeMode === 2, 'sizes what it holds', '会改里面东西的大小'],
            [kids.some(kid => 'x' in movesOf(kid)), 'holds what an animation moves', '里有会被动画移动的东西'],
            [isUneven, 'has cells of several sizes', '格子大小不一']
          ].find(([isSo]) => isSo) ?? [];
      if (en) {
        const [name, title] = LAYOUT_WORDS[layout],
          gaps = (isGrid ? [spacingX, spacingY] : [layout === 'row' ? spacingX : spacingY]).map(one => number(one));
        tell(
          node,
          `What a layout holds stands where it stood, as the layout ${en}. It was ${name} with ${gaps.join(' and ')} between, and code has to place what comes later`,
          `排版${zh}，里面的东西按原来的位置写死。原来是${title}，间距 ${gaps.join('、')}，后加的要自己排`
        );
        return undefined;
      }
      const edges = [props.paddingTop, props.paddingRight, props.paddingBottom, props.paddingLeft].map((one, i) =>
          isGrid || i % 2 !== along ? one : 0
        ),
        level = [node.anchor[0], 1 - node.anchor[1]][1 - along],
        // Below a thing a column here goes on at a whole unit, and in Cocos right where that ends. Nothing is below the last.
        highs = kids.slice(0, Math.max(1, kids.length - 1)).map(kid => spanOf(kid, 1, props)),
        [over = 0, ...others] = highs.map(one => Math.ceil(one) - one),
        spare = others.every(one => isNear(one, over)) ? over : 0;
      return {
        ...{ side: isGrid ? undefined : 1 - along, edges, affectedByScale: props.affectedByScale },
        grows: [0, 1].map(i => resizeMode === 1 && i === (isGrid ? 1 - along : along)),
        options: said(
          {
            layout: quote(layout),
            // What code puts into an empty row stands with its middle at the point of the row.
            align: isGrid ? undefined : kids.length || level === 0.5 ? "'center'" : level === 1 ? "'end'" : undefined,
            gap: number(layout === 'column' ? spacingY - spare : spacingX),
            rowGap: isGrid && spacingY !== spacingX ? number(spacingY) : undefined,
            padding: edges.every(one => one === edges[0])
              ? number(edges[0])
              : `[${edges.map(one => number(one)).join(', ')}]`,
            columns: isGrid && constraint === 2 ? number(constraintNum) : undefined,
            rows: isGrid && constraint === 1 ? number(constraintNum) : undefined,
            down: isGrid && startAxis === 1 ? 'true' : undefined
          },
          { gap: '0', padding: '0' }
        )
      };
    }
    /** How long the part that shows a node is on one side of the box around it. */
    const lengthOf = (node, i, { size, tall = size[1] } = lookOf(node) ?? node) =>
      Math.abs(scaleOf(node)[i]) * [size[0], tall][i];
    /** The `Widget` that holds a node in the box around it. One that goes by another node is only right where that stood. */
    const widgetOf = node => node.parts.find(part => part.enabled && part.type === 'cc.Widget' && !part.props.target);
    /** Whether a prefab that stands in this file begins with a node. */
    const isBegun = node => isBeginning(node, above.get(node));
    /**
     * The box that a node is for its children. A side is elastic if it may get another length: on another screen, as another
     * file has the prefab, or, as `grows` tells, with other words.
     */
    function boxOf(node, around, grows = [false, false], takesMore = false) {
      const { alignFlags = 0 } = widgetOf(node)?.props ?? {},
        begun = node === top ? tree : isBegun(node) && files.get(node.prefab),
        isElastic = SIDES.map(
          ({ marks: [near, far] }, i) =>
            grows[i] ||
            stretched.get(begun?.file)?.[i] ||
            (around.isElastic[i] && (alignFlags & near) > 0 && (alignFlags & far) > 0)
        ),
        flow = flowOf(node, isElastic, takesMore);
      return {
        ...{ anchor: node.anchor, flow, isElastic },
        // A row without a height of its own is as high as what it holds.
        size: node.size.map((one, i) =>
          i === flow?.side ? one || Math.max(0, ...node.children.map(child => lengthOf(child, i))) : one
        )
      };
    }
    const isMiddle = node => node.anchor.every(one => one === 0.5),
      /** Its point as shares of its size, from the top left, as code. */
      pointIn = ({ anchor: [across, up] }) => `[${[across, 1 - up].map(one => number(one)).join(', ')}]`,
      /** Whether its point can be a share of its size, and so stay where it is in another picture or in other words. */
      hasShares = look => look.isPicture || look.isWords || 'pivot' in (look.options ?? {});
    /** Whether a node has to stand by its point: code and clips put that somewhere, and it turns and grows around it. */
    function needsPoint(node, look, box) {
      if (isMiddle(node) || scrolled.has(node.path)) return false;
      if (isMoved(node) || node.children.some(isMoved) || leanOf(node)) return true;
      if (!look.grows.includes(true)) return !(isFree(node) && isPlain(node));
      return hasShares(look) && !isFree(node) && !box.flow && !box.isElastic.includes(true);
    }
    /** What holds a node at the edges of a column or a row that may get wider or higher than it was made, as options. */
    const heldAcross = (node, { flow, isElastic }) =>
      flow && isElastic[flow.side] && widgetOf(node) && heldBy(widgetOf(node), SIDES[flow.side]);
    /**
     * Whether a node in a row, a column or a grid needs a box around it that stands there: a layout of Cocos does not see how
     * a node turns, that it is mirrored around an edge or, unless it is told to, how it is scaled, and one here has no place
     * for what stands beside an edge.
     */
    function needsCell(node, box) {
      const { flow } = box,
        moved = movesOf(node),
        isScaled = !scaleOf(node).every(one => isNear(Math.abs(one), 1)) || 'scaleX' in moved,
        isBeside = scaleOf(node).some((one, i) => one < 0 && node.anchor[i] !== 0.5),
        { near, far } = SIDES[flow?.side] ?? {},
        held = heldAcross(node, box) || {};
      if (!flow) return false;
      if (node.euler[2] % 360 !== 0 || isBeside || leanOf(node) || 'rotation' in moved) return true;
      if (isScaled && !flow.affectedByScale) return true;
      return near in held || far in held;
    }
    /**
     * Whether a node needs a box around it that has no size and stands at the point of the box that is there: code has the
     * node, which turns and grows around a point beside its middle, and in a box that gets other lengths `x` and `y` do not go
     * with that point.
     */
    function needsSpot(node, { flow, isElastic }) {
      if (flow || !isElastic.includes(true) || widgetOf(node) || scrolled.has(node.path)) return false;
      return node.path !== top.path && isAsked(node) && !isMiddle(node);
    }
    /**
     * How far a part has to go from where its box puts it, in its own units. A row or a column puts all that is in it in its
     * middle, on a whole unit. An edge may be put at a share of the box alone.
     */
    function missOf(node, { size: room, anchor, flow }, look, options = {}) {
      const scale = scaleOf(node).map(one => one * (look.scale ?? 1)),
        { length, start } = standOf(node, look, { size: room, anchor }),
        widget = widgetOf(node),
        /** Where the box puts the near edge. */
        putOn = (side, i) => {
          if (flow) {
            if (flow.side !== i) return start[i];
            const [near, far] = i ? [flow.edges[0], flow.edges[2]] : [flow.edges[3], flow.edges[1]];
            return Math.round(near + Math.max(0, room[i] - near - far - length[i]) / 2);
          }
          const [, share] = /^'([\d.]+)%'$/.exec(options[side.near] ?? options[side.far]) ?? [];
          if (!share || (widget && heldBy(widget, side))) return start[i];
          const far = (room[i] * share) / 100;
          return side.near in options ? far : room[i] - far - length[i];
        };
      return SIDES.map((side, i) => {
        const miss = scale[i] && (putOn(side, i) - start[i]) / scale[i];
        return Math.abs(miss) > 0.01 ? miss : 0;
      });
    }
    /** Where a part stands in its box, and how large it is, as options. `box` is that of the node around it. */
    function placeOf(node, box, look) {
      const { size, grows, isOwnSize } = look,
        stand = standOf(node, look, box),
        { share, point, pin, pivot, middle, length, start } = stand,
        kindOf = one => JSON.stringify([one.size, one.anchor, one.children.length, one.parts.map(part => part.type)]),
        // What is alike is held alike.
        hasPoint = (above.get(node)?.children ?? [node]).some(
          one => kindOf(one) === kindOf(node) && needsPoint(one, look, box)
        ),
        isByPoint = hasPoint && !box.isElastic.includes(true),
        // What has an `anchor` stands by that, and not by its corner, wherever neither an edge nor the middle holds it.
        isPinned = look.isPinned || (hasPoint && !isMiddle(node)),
        isStraight = node.euler[2] % 360 === 0 && scaleOf(node).every(one => one > 0),
        isStill = isStraight && isFree(node) && !hasPoint && !isPinned,
        isFull =
          ![!isStill, !isPlain(node), isOwnSize, isBar(node), ...grows, ...box.isElastic].includes(true) &&
          size.every((one, i) => Number.isInteger(one) && isNear(one, box.size[i]) && isNear(start[i], 0)),
        widget = widgetOf(node),
        // A widget has put a label where its last words would stand, and from there it grows by its point.
        isLate = partOf(node, 'cc.Label') && widget?.props.alignMode !== 1,
        // To a widget nothing is turned.
        measured = standOf({ ...node, euler: [0, 0, 0] }, { size: isLate ? node.size : size }, box),
        bar = bars.get(node.path),
        across = SIDES[box.flow?.side]?.length,
        place = across in (heldAcross(node, box) || {}) ? { [across]: "'100%'" } : {};
      for (const [i, side] of box.flow ? [] : SIDES.entries()) {
        // What is scrolled along a side begins at its start.
        if (scrolled.get(node.path)?.[i]) continue;
        const isElastic = box.isElastic[i],
          ends = [stand, measured].map(one => [one.start[i], -one.start[i] - one.length[i], one.middle[i]]),
          held =
            isElastic &&
            widget &&
            heldBy(
              widget,
              side,
              ends[0].map((one, n) => one - ends[1][n]),
              box.size[i]
            ),
          // Where the point of the box is, by which its children stand: 0 is the near edge, and 1 the far one.
          level = isElastic ? [box.anchor[0], 1 - box.anchor[1]][i] : undefined,
          // The edge of the part that stays where it is while the part or the box gets another length.
          edge =
            bar?.mode === i
              ? bar.reverse
                ? 1 - i
                : i
              : isStraight && grows[i] && (!isElastic || (isAsked(node) && !isMoved(node))) && share[i] % 1 === 0
                ? share[i]
                : level;
        if (held) Object.assign(place, isPinned && side.length in held ? { [side.near]: '0', [side.far]: '0' } : held);
        else if (isByPoint) place[side.at] = number(point[i]);
        else if (isFull) place[side.length] = "'100%'";
        else if (isElastic && edge !== level)
          place[edge ? side.far : side.near] = `'${number(Math.abs(edge - level) * 100)}%'`;
        else if (edge === 1) place[side.far] = number(box.size[i] - start[i] - length[i]);
        else if (edge === 0 || (isStill && !isElastic && isOwnSize && isNear(start[i], 0)))
          place[isElastic ? side.near : side.at] = number(start[i]);
        else place[side.middle] = number(middle[i] - box.size[i] / 2);
      }
      for (const [i, { near, far, length }] of SIDES.entries())
        if (!isOwnSize && !grows[i] && !(length in place) && !(near in place && far in place))
          place[length] = number(size[i]);
      const miss = missOf(node, box, look, place),
        // What a finger makes larger beside the place where its box puts it grows around its point there.
        hasAnchor = (hasPoint && (isByPoint || !isMiddle(node))) || (pressed.has(node.path) && miss.some(Boolean)),
        its =
          hasShares(look) && !miss.some(Boolean)
            ? { pivot: `[${pivot.map(one => number(one, 5)).join(', ')}]` }
            : { anchor: `[${pin.map((one, i) => number(one - miss[i])).join(', ')}]` };
      return { ...(hasAnchor && its), ...place, ...turnOf(node, look.scale) };
    }
    /** How much of a node can be seen, and whether it takes touches. */
    const stateOf = (node, look, box) => ({
      alpha: seen(node.opacity, (!look?.shade && look?.tint) || '#ffffff'),
      visible: node.active && !look?.isOff ? undefined : 'false',
      collapse: box?.flow && (!node.active || isAsked(node)) ? 'true' : undefined,
      solid: partOf(node, 'cc.BlockInputEvents') ? 'true' : undefined
    });
    /** Has a part stand where the original did, beside where its box puts it, as code. */
    const asideOf = (node, box, look, options) =>
      missOf(node, box, look, options).flatMap((miss, i) =>
        miss ? [`anchorOffset${'XY'[i]} = ${number(JSON.parse(options.anchor ?? '[0, 0]')[i] + miss)}`] : []
      );

    /* The parts. */

    const make = (node, start, options, more) => ({
        ...{ key: node.path, node, name: node.name, make: start, first: [], parts: [], after: [], aside: [] },
        options: said({ name: more?.key ? undefined : calledIn(node), ...options }, { x: '0', y: '0', ...UNSAID }),
        ...more
      }),
      /** The name that the part of a node needs. A prefab whose own name is asked for would give it to this one. */
      calledIn = node =>
        [node.name, files.get(node.prefab)?.root.name].some(name => sought.has(name)) ? quote(node.name) : undefined,
      FULL = { width: "'100%'", height: "'100%'" };
    /** What shows a node as a part of its own, below all else in the part that the node is. */
    function layerOf(node, look, isLoose) {
      const key = `${node.path}|${look.type}`,
        edges = look.size.every(Number.isInteger) ? FULL : { left: '0', right: '0', top: '0', bottom: '0' };
      layers.add(key);
      looks.set(node.path, key);
      return make(
        node,
        look.make,
        {
          loose: isLoose ? 'true' : undefined,
          ...(look.isOwnSize && !look.isPicture ? { centerX: '0', centerY: number(look.down ?? 0) } : edges),
          scale: number(look.scale ?? 1, 5),
          ...{ ...look.options, alpha: look.shade },
          visible: look.isOff ? 'false' : undefined
        },
        { key, name: `${node.name}-${look.type.replace(/^.*\./, '')}` }
      );
    }
    /** What shows a node, and what the node holds: beside that, or in it if its colour lets that through as well. */
    const holding = (layer, { shade }, children) => (shade ? [{ ...layer, parts: children }] : [layer, ...children]);
    /** What a button does while a finger is on it. `words` are what the node shows, if that is no picture. */
    function pressOf(node, { props }, words) {
      const { transition, duration, zoomScale, target } = props,
        pictureIn = state => {
          const found = props[`${state}Sprite`] && pictureOf(node, props[`${state}Sprite`].asset);
          return found && quote(found.id);
        },
        states = (of, usual) =>
          object(said({ up: of('normal'), over: of('hover'), down: of('pressed'), disabled: of('disabled') }, usual)),
        given = {
          1: () => ({
            colors: states(state => color(props[`${state}Color`]), {
              ...{ up: '0xffffff', over: '0xd3d3d3', down: '0xffffff', disabled: '0x7c7c7c' }
            })
          }),
          2: () => ({ pictures: states(pictureIn) }),
          3: () => ({ scale: number(zoomScale) })
        }[transition]?.();
      if (!given) return [];
      if (
        transition === 1 &&
        ['normal', 'hover', 'pressed', 'disabled'].some(state => props[`${state}Color`].length > 7)
      )
        tell(node, 'What a button is tinted with has to be solid here', '按钮各状态的颜色在这里不能半透明');
      const other = target && target.node !== node.path ? target.node : transition === 1 && words,
        more = { seconds: number(duration), target: other ? at(other) : undefined };
      return [
        `${use('press')}(${use('frame')}, ${at(node.path)}, ${object({ ...given, ...said(more, { seconds: '0.1' }) })});`
      ];
    }
    /** A button, a switch or one of several of which one is on. */
    function buttonOf(node, part, look, flow, children) {
      const isSwitch = engineTypeOf(part) === 'cc.Toggle',
        group = isSwitch && partOf(above.get(node), 'cc.ToggleContainer'),
        // Of a group the first is on that is said to be. If none is, the first of all is, unless none has to be.
        switches = group ? above.get(node).children.flatMap(child => partOf(child, 'cc.Toggle') ?? []) : [part],
        chosen = switches.find(one => one.props.isChecked) ?? (group && !group.props.allowSwitchOff && switches[0]),
        mark = isSwitch && children.find(one => one.key === part.props.checkMark?.node),
        others = children.filter(one => one !== mark),
        // Words are no skin. They stand on it, as does a picture that a clip changes, or that has to fade what is on it.
        isFace =
          look?.isPicture && !look.isOff && (mark || !(changesLook(movesOf(node)) || (look.shade && others.length))),
        layer = look && (mark || !isFace) ? layerOf(node, look, flow) : undefined,
        { picture, ...rest } = isFace ? said({ ...look.options, alpha: look.shade }) : {},
        face = Object.keys(rest).length ? `${picture}, ${object(rest)}` : (picture ?? '');
      if (group && !choices.has(above.get(node).path)) choices.set(above.get(node).path, claim(taken, 'group'));
      if (group && group.props.allowSwitchOff)
        tell(
          node,
          'All switches of a group can be off in the original, and one is always on here',
          '一组开关在原作里可以全部关掉，这里总有一个亮着'
        );
      if (isSwitch && part.props.checkMark && !mark) {
        handed.add(part.props.checkMark.node);
        tell(
          node,
          'Its mark does not lie right in it, so code has to show and to hide that as the switch goes on and off',
          '它的勾不是直接放在它下面的，开和关的时候要用代码让勾出现和消失'
        );
      }
      if (mark) {
        delete mark.options.visible;
        if (flow) mark.options.loose = 'true';
        // Code has the picture of a switch as its `icon`, like that of a button.
        if (isFace) {
          layers.delete(layer.key);
          looks.delete(node.path);
        }
      }
      return {
        make: isSwitch ? (group ? 'ui.radio(' : 'ui.toggle(') : 'ui.button(',
        options: {
          group: group && choices.get(above.get(node).path),
          value: group ? quote(node.name) : undefined,
          on: part === chosen ? 'true' : undefined,
          enabled: part.props.interactable ? undefined : 'false',
          skin: mark ? undefined : `${use('face')}(${face})`
        },
        inside: mark && {
          first: [`${use('meetTouches')}(root);`],
          parts: [...(isFace ? [layer] : []), mark],
          back: `return { ${isFace ? `icon: ${at(layer.key)}, ` : ''}show: (_state, isOn = false) => void (${at(mark.key)}.visible = isOn) };`
        },
        parts: isFace || !layer ? others : holding(layer, look, others),
        after: pressOf(node, part, !isFace && layer?.key)
      };
    }
    /** A slider: the middle of its thumb goes from one end to the other, so the track is longer by a thumb. */
    function sliderOf(node, { props }, look, children) {
      const isUpright = props.direction === 1,
        thumb = children.find(one => one.key === props.handle?.node),
        beyond = number(-(thumb?.node.size[isUpright ? 1 : 0] ?? 0) / 2),
        [{ near, far }, { length, middle }] = isUpright ? SIDES.toReversed() : SIDES,
        track = make(
          node,
          'ui.box(',
          { [near]: beyond, [far]: beyond, [length]: "'100%'" },
          {
            ...{ key: `${node.path}|track`, name: 'track' }
          }
        );
      if (thumb) {
        const across = isUpright ? 0 : 1,
          stand = standOf(thumb.node, lookOf(thumb.node) ?? thumb.node, node);
        for (const name of SIDES.flatMap(one => [one.near, one.far, one.middle, one.at])) delete thumb.options[name];
        thumb.options[middle] = number(stand.middle[across] - node.size[across] / 2);
        if (buttonIn(nodes.get(thumb.key))?.props.transition)
          tell(thumb.node, 'The thumb of a slider looks the same under a finger', '滑块的钮按下时不会变样');
      }
      return {
        make: 'ui.slider(',
        options: { vertical: isUpright ? 'true' : undefined, max: '1', value: number(props.progress), seconds: '0' },
        inside: {
          parts: [...(look ? [layerOf(node, look)] : []), track, ...(thumb ? [thumb] : [])],
          back: `return { track: ${at(track.key)}${thumb ? `, thumb: ${at(thumb.key)}` : ''} };`
        },
        parts: children.filter(one => one !== thumb)
      };
    }
    /** What is typed in. The two labels of an `EditBox` say how its words look. */
    function fieldOf(node, { props }) {
      const propsOf = ref => nodes.get(ref?.node)?.parts.find(part => engineTypeOf(part) === 'cc.Label')?.props,
        words = propsOf(props.textLabel),
        prompt = propsOf(props.placeholderLabel),
        key = `${node.path}|cc.EditBox`,
        isLong = props.inputMode === 0;
      if ([2, 3, 4].includes(props.inputFlag))
        tell(node, 'What is typed here is not made capital by itself', '输入的字母不会自动变成大写');
      layers.add(key);
      return make(
        node,
        'ui.field(',
        said(
          {
            ...{ left: '2', right: '0', top: '0', bottom: '0' },
            ...(words && {
              ...{
                size: number(words.fontSize),
                color: color(words.color),
                align: quote(ALIGNS[words.horizontalAlign])
              },
              verticalAlign: isLong ? undefined : quote(LEVELS[words.verticalAlign])
            }),
            ...{ text: quote(props.string), prompt: quote(prompt?.string ?? '') },
            promptColor: prompt && color(prompt.color),
            maxLength: props.maxLength < 0 ? undefined : number(props.maxLength),
            password: props.inputFlag === 0 ? 'true' : undefined,
            lines: isLong ? 'true' : undefined,
            inputMode: KEYBOARDS[props.inputMode] && quote(KEYBOARDS[props.inputMode]),
            enterKeyHint: ENTERS[props.returnType] && quote(ENTERS[props.returnType])
          },
          { size: '30', color: '0xffffff', align: "'left'", verticalAlign: "'top'", text: "''", prompt: "''" }
        ),
        { key, name: `${node.name}-field` }
      );
    }
    /** What a `ScrollView` or a `PageView` moves, in the part that moves it. `box` is that of the node around it. */
    function areaItem(key, node, place, { part, content }, box) {
      const { props } = part,
        isPages = engineTypeOf(part) === 'cc.PageView',
        [across, down] = scrolled.get(content.path),
        // Where it is scrolled to at first. What begins inside of the area goes to its start by itself.
        begins = standOf(content, { size: content.size }, node).start.flatMap((one, i) =>
          !isPages && [across, down][i] && one < -0.5 ? [`${at(key)}.scroll${'XY'[i]} = ${number(-one)};`] : []
        );
      return make(
        node,
        `${use(isPages ? 'pages' : 'scroll')}(ui, ${use('frame')}, `,
        said(
          {
            ...place,
            ...(isPages
              ? {
                  ...{ vertical: String(down), brake: number(props.brake), seconds: number(props.pageTurningSpeed) },
                  ...{ threshold: number(props.scrollThreshold), flick: number(props.autoPageTurningThreshold) },
                  free: String(props.sizeMode === 1)
                }
              : {
                  ...{ horizontal: String(across), vertical: String(down) },
                  ...{ inertia: String(props.inertia), brake: number(props.brake) }
                }),
            ...{ bounce: String(props.elastic), bounceSeconds: number(props.bounceDuration) },
            takes: props.cancelInnerEvents === false ? 'false' : undefined
          },
          {
            ...{ horizontal: 'true', vertical: String(!isPages), inertia: 'true', brake: '0.5', bounce: 'true' },
            ...{ bounceSeconds: '1', seconds: '0.3', threshold: '0.5', flick: '100', free: 'false' }
          }
        ),
        { key, first: begins, parts: [{ ...itemOf(content, box), under: `${at(key)}.content` }] }
      );
    }

    /** A node in a box of its own in a row, a column or a grid. It stands in that as it stood in the layout. */
    function cellOf(node, { size, anchor, isElastic, flow }) {
      const isAlong = SIDES.map((_, i) => i !== flow.side),
        long = SIDES.map((_, i) => spanOf(node, i, flow)),
        inner = { ...node, active: true, pos: node.pos.map((one, i) => (isAlong[i] ? 0 : one)) };
      above.set(inner, above.get(node));
      if (!node.active || isAsked(node))
        tell(
          node,
          'A box of its own holds it in its row, column or grid. What hides or shows it there is `visible` of that box, its `parent`',
          '在排版里，它外面多套了一个盒子。要藏它、显示它，改那个盒子（它的 `parent`）的 `visible`'
        );
      return make(
        node,
        'ui.box(',
        {
          ...Object.fromEntries(SIDES.map((side, i) => [side.length, isAlong[i] ? number(long[i]) : "'100%'"])),
          ...stateOf(node, undefined, { flow }),
          alpha: undefined
        },
        {
          ...{ key: `${node.path}|cell`, name: `${node.name}-cell` },
          parts: [
            itemOf(inner, {
              size: long.map((one, i) => (isAlong[i] ? one : size[i])),
              anchor: anchor.map((one, i) => (isAlong[i] ? node.anchor[i] : one)),
              isElastic: isElastic.map((one, i) => one && !isAlong[i])
            })
          ]
        }
      );
    }
    /** A node in a box that has no size, and stands at the point of the box around that. */
    function spotOf(node, { anchor }) {
      const inner = { ...node },
        place = SIDES.map(({ near, middle }, i) => {
          const level = i ? 1 - anchor[1] : anchor[0];
          return level === 0.5 ? [middle, '0'] : [near, `'${number(level * 100)}%'`];
        });
      above.set(inner, above.get(node));
      return make(
        node,
        'ui.box(',
        { ...Object.fromEntries(place), width: '0', height: '0' },
        {
          ...{ key: `${node.path}|spot`, name: `${node.name}-spot` },
          parts: [itemOf(inner, { size: [0, 0], anchor: [0.5, 0.5], isElastic: [false, false] })]
        }
      );
    }
    /** What the nodes in another one are here. `key` is that of what shows the other, on whose bones some may hang. */
    const itemsIn = (kids, box, key) =>
      kids.map(node => {
        const bone = sockets.get(node.path);
        if (bone === undefined) return itemOf(node, box);
        // It stands at the point of the bone, whatever it says itself.
        const inner = {
          ...{ ...node, pos: [0, 0, 0], scale: [1, 1, 1], euler: [0, 0, 0] },
          parts: node.parts.filter(part => part.type !== 'cc.Widget')
        };
        above.set(inner, above.get(node));
        return {
          ...itemOf(inner, { size: [0, 0], anchor: [0.5, 0.5], isElastic: [false, false] }),
          under: `${at(key)}.socket(${quote(bone)})`
        };
      });
    /**
     * What a map has that is none of its layers, what of these is not as in the file, as code, and what lies in them. `key` is
     * that of the map. A layer is no part of the skin: the map gives it by its name.
     */
    function layersOf(node, key) {
      const map = mapOf(partOf(node, MAP)?.props),
        layers = map ? layersIn(node, map) : [],
        known = new Set(layers.map(([child]) => child)),
        /** What the file has no layer for shows nothing, so only code has a use for it. */
        lost = map
          ? node.children.filter(
              one => !known.has(one) && one.parts.some(({ type }) => /^cc\.Tiled(?:Layer|ObjectGroup)$/.test(type))
            )
          : [],
        room = child => ({ size: child.size, anchor: child.anchor, isElastic: [false, false] });
      for (const child of lost)
        tell(
          child,
          'The file of the map has no layer of that name, so the original shows none either',
          '地图文件里没有叫这个名字的图层，原作里也看不见这一层'
        );
      for (const [child, { name }] of layers) {
        special.set(child.path, `${at(key)}.layer(${quote(name)})`);
        noteRest(child);
      }
      return {
        kids: node.children.filter(
          one => !known.has(one) && !(lost.includes(one) && !one.children.length && !isAsked(one))
        ),
        lines: layers.flatMap(([child, layer]) => layerLines(node, child, layer)),
        parts: layers.flatMap(([child, { type }]) =>
          child.children.map(one => {
            if (type !== 'tilelayer') return { ...itemOf(one, room(child)), under: at(child.path) };
            const inner = { ...one, active: false };
            above.set(inner, child);
            tell(
              one,
              'In Cocos nothing is seen of what lies in a layer of tiles until `addUserNode` is called for it, so it is hidden. Show it once it is in `among` of the layer',
              '放在瓦片图层里的东西，在 Cocos 里要调用过 `addUserNode` 才看得见，所以先藏起来。把它加进图层的 `among` 以后再显示'
            );
            return { ...itemOf(inner, room(child)), under: at(child.path) };
          })
        )
      };
    }
    /** What a layer of a map has that is not in the file, as code. */
    function layerLines(node, child, { type, visible }) {
      const isTiles = type === 'tilelayer',
        shows = partOf(child, isTiles ? TILES : 'cc.Sprite'),
        { color: tint = '#ffffff' } = shows?.props ?? {},
        scale = scaleOf(child),
        turn = (child.euler[2] * Math.PI) / 180,
        [cos, sin] = [Math.cos(turn), Math.sin(turn)],
        // Cocos brings tiles to the point of their layer as if that were as large as it is once it is scaled.
        [right, up] = child.size.map((one, i) => one * child.anchor[i] * scale[i] * (1 - scale[i])),
        // Groups of objects and pictures stand where the file has them, wherever they were saved.
        [x, y] = isTiles ? [child.pos[0] + right * cos - up * sin, -child.pos[1] - right * sin - up * cos] : [0, 0],
        point = [node.anchor[0], 1 - node.anchor[1]].map((one, i) => one * node.size[i]),
        isHidden = visible !== false && (!child.active || (type !== 'objectgroup' && !shows)),
        options = said(
          {
            x: isNear(x, 0) ? undefined : number(point[0] + x),
            y: isNear(y, 0) ? undefined : number(point[1] + y),
            ...turnOf(child),
            alpha: seen(child.opacity, tint),
            visible: isHidden ? 'false' : undefined
          },
          UNSAID
        );
      return [
        ...(Object.keys(options).length ? [`${at(child.path)}.set(${object(options)});`] : []),
        ...(color(tint) === UNSAID.tint ? [] : [`${at(child.path)}.tint = ${color(tint)};`])
      ];
    }
    /** What a node is here, with all that stands in it. */
    function itemOf(node, box) {
      if (needsCell(node, box)) return cellOf(node, box);
      if (needsSpot(node, box)) return spotOf(node, box);
      const view = isBegun(node) && viewItem(node, box);
      if (view) return view;
      noteRest(node);
      const look = lookOf(node),
        area = areas.get(node.path),
        field = partOf(node, 'cc.EditBox'),
        button = buttonIn(node),
        slider = partOf(node, 'cc.Slider'),
        isSplit = !button && !slider && !look?.isOff && (look?.shade !== undefined || look?.isScaled),
        // What is switched off, or holds no parts itself, lies in a box with them.
        isBox =
          button ||
          slider ||
          !look ||
          isSplit ||
          ((look.isAlone || look.isOff) && (node.children.length > 0 || field !== undefined)) ||
          // A picture is as large as it says, and goes with the box that a layout makes longer.
          (look.isPicture && boxOf(node, box, look.grows).flow?.grows.includes(true)),
        inner = boxOf(node, box, isBox && !isSplit ? undefined : look.grows),
        { flow } = inner,
        gone = [area?.content.path, field?.props.textLabel?.node, field?.props.placeholderLabel?.node],
        // A finger takes the slider, and not the button that Cocos has for its thumb.
        plain = child =>
          child.path === slider?.props.handle?.node
            ? { ...child, parts: child.parts.filter(one => engineTypeOf(one) !== 'cc.Button') }
            : child,
        shows = isBox && look ? `${node.path}|${look.type}` : node.path,
        mapped = layersOf(node, shows),
        children = [
          ...itemsIn(mapped.kids.filter(child => !gone.includes(child.path)).map(plain), inner, shows),
          ...mapped.parts
        ],
        boxLook = isSplit
          ? { size: look.size, grows: look.grows }
          : { size: button && look?.isWords ? look.size : inner.size, grows: flow?.grows ?? [false, false] };
      if (area && area.node.path !== node.path) {
        const place = { ...placeOf(node, box, boxLook), ...stateOf(node, undefined, box) },
          item = areaItem(node.path, node, place, area, inner);
        special.set(`${area.node.path}|${area.part.type}`, at(node.path));
        item.parts.push(...children);
        return item;
      }
      if (area) {
        const key = `${node.path}|${area.part.type}`;
        layers.add(key);
        children.unshift(areaItem(key, node, FULL, area, inner));
      }
      if (field) children.unshift(fieldOf(node, field));

      const shape = isBox ? boxLook : look,
        [missing] = node.parts.flatMap(part => (part.enabled && missingIn(part) ? [missingIn(part)] : [])),
        {
          make: start,
          options,
          ...more
        } = button
          ? buttonOf(node, button, look, flow, children)
          : slider
            ? sliderOf(node, slider, look, children)
            : isBox
              ? { make: 'ui.box(', parts: look ? holding(layerOf(node, look, flow), look, children) : children }
              : {
                  ...{ make: look.make, options: look.options, parts: children },
                  first: flow ? [`${at(node.path)}.arrange(${object(flow.options)});`] : []
                },
        item = make(
          node,
          start,
          {
            ...placeOf(node, box, shape),
            ...(isBox && flow?.options),
            ...{ ...options, ...stateOf(node, isBox && look?.isOff ? undefined : look, box) }
          },
          more
        );
      if (isSplit && isAsked(node)) {
        handed.add(node.path).add(looks.get(node.path));
        // A script that has what shows the node calls that by the name.
        if (!isTaken(node)) item.name += '-box';
      }
      if (missing)
        item.note = say(`${missing[0]} stood here, and has to be made anew.`, `这里原来是${missing[1]}，要另外做。`);
      item.aside = asideOf(node, box, shape, item.options);
      (isBox ? item.parts.find(one => one.key === shows) : item)?.first.push(...mapped.lines);
      cut(node, item, isBox);
      return item;
    }
    /** Shows only a part of what a node holds. */
    function cut(node, item, isBox) {
      const { type, segments, inverted } = partOf(node, 'cc.Mask')?.props ?? {},
        sprite = type === 3 && partOf(node, 'cc.Sprite')?.props.spriteFrame,
        picture = sprite && pictureOf(node, sprite.asset),
        // The `alphaThreshold` that the editor saves has no effect in Cocos 3.8.
        cutBy = shape => {
          const how = said({ ...shape, inverted: String(inverted) }, { inverted: 'false' });
          item.after.push(
            `${use('mask')}(${[at(item.key), ...(Object.keys(how).length ? [object(how)] : [])].join(', ')});`
          );
        };
      if (type === 0 && isBox && !inverted) item.options.clip = 'true';
      else if (type === 0) cutBy({});
      else if (type === 1) cutBy({ round: number(segments ?? 64) });
      else if (picture) cutBy({ picture: quote(picture.id) });
      else if (type !== undefined)
        tell(node, 'The shape that cuts out what it holds has to be made anew', '遮罩的形状没有对应的写法，要另外做');
    }
    /** Says what scripts draw with on a node as long as they choose nothing else, if the editor has changed that. */
    function noteBrush(
      node,
      { lineWidth = 1, strokeColor = '#000000', fillColor = '#ffffff', lineCap = 0, lineJoin = 2 }
    ) {
      const call = (name, ...all) => Array(2).fill(`\`${name}(${all.filter(Boolean).join(', ')})\``),
        brush = [
          (lineWidth !== 1 || strokeColor !== '#000000') &&
            call('stroke', number(lineWidth), color(strokeColor), seen(255, strokeColor)),
          fillColor !== '#ffffff' && call('fill', color(fillColor), seen(255, fillColor)),
          [undefined, ['lines with round ends', '圆头的线'], ['lines with square ends', '方头的线']][lineCap],
          [
            ['bevelled corners', '削平的拐角'],
            ['round corners', '圆的拐角']
          ][lineJoin]
        ].filter(Boolean);
      if (brush.length)
        tell(
          node,
          `The editor has set what scripts draw with there: ${brush.map(([en]) => en).join(', ')}`,
          `编辑器里设过脚本在这里画图用的笔：${brush.map(([, zh]) => zh).join('、')}`
        );
    }
    /** Says what of a node is not here, and does what is done once all parts are there. */
    function noteRest(node) {
      const bar = partOf(node, 'cc.ScrollBar')?.props,
        progress = partOf(node, 'cc.ProgressBar')?.props;
      if (bar?.scrollView && bar.handle) {
        const more = {
          vertical: String(bar.direction === 1),
          hideSeconds: bar.enableAutoHide ? number(bar.autoHideTime) : undefined
        };
        tail.push(
          `${use('scrollBar')}(${at(`${bar.scrollView.node}|${bar.scrollView.part}`)}, ${at(bar.handle.node)}, ${object(said(more))});`
        );
      }
      if (partOf(node, 'cc.Graphics') && !partOf(node, 'cc.Mask')) noteBrush(node, partOf(node, 'cc.Graphics').props);
      if (progress?.barSprite) {
        const { mode, reverse, totalLength, barSprite } = progress,
          share = 'Math.max(0, Math.min(1, share))',
          long = totalLength === 1 ? share : `${number(totalLength)} * ${share}`,
          change = mode === 2 ? `fillRange = ${reverse ? '-' : ''}${long}` : `set({ ${SIDES[mode].length}: ${long} })`;
        special.set(`${node.path}|cc.ProgressBar`, `(share: number) => void (${at(barSprite.node)}.${change})`);
      }
      for (const part of node.parts) {
        const { type, script, enabled } = part,
          [en, zh] = missingIn(part) ?? [];
        if (!enabled || script || READ.test(type) || FOR_SCRIPTS.test(type) || (type in MISSING && !en)) continue;
        if (en)
          tell(
            node,
            `${en} has to be made anew, and an empty box holds its place`,
            `${zh}要另外做，先放一个空盒子占着位置`
          );
        else tell(node, `Nothing here does what a \`${type}\` does`, `\`${type}\` 没有对应的做法`);
      }
    }
    /**
     * A prefab in this file as a skin of its own shows it, and after that what is different here. Nothing, if the two do not
     * hold the same things: then all of it is written here.
     */
    function viewItem(node, box) {
      const source = files.get(node.prefab),
        { tree: other, added } = fitted(node, source) ?? {};
      if (!other) return undefined;
      const { returned } = skinOf(source.file),
        [then, now] = [partsIn(source), partsOf(other)],
        changes = changesBetween(then, now),
        /** The part of the other skin that has a key there. */
        partAt = key => {
          const [way, part = ''] = key
            .replace(/\|view$/, '')
            .slice(source.root.path.length)
            .split('|');
          if (!way && !part) return node.path;
          return returned.has(`${way}|${part}`) ? `${node.path}${way}|${part}` : undefined;
        };
      if (!changes || changes.some(one => !partAt(one.key))) return undefined;
      views.set(node.path, source);
      for (const kind of ['pictures', 'fonts', 'actors', 'maps'])
        for (const one of now.shown[kind].difference(then.shown[kind])) shown[kind].add(one);
      for (const [text, all] of now.told)
        if (!then.told.has(text))
          for (const one of all) teller(told)({ path: node.path + one.slice(source.root.path.length) }, text, text);

      const isOwnSize = node.size.every((one, i) => isNear(one, source.root.size[i])),
        look = { size: node.size, grows: [false, false], isOwnSize, isPinned: 'anchor' in then.stand },
        { scale, rotation, ...place } = placeOf(node, box, look),
        state = Object.fromEntries(
          Object.keys({ ...then.stand, ...now.stand })
            .filter(name => then.stand[name] !== now.stand[name])
            .map(name => [name, now.stand[name] ?? UNSAID[name] ?? 'undefined'])
        ),
        // The skin says some of these of its box after what is said here.
        { after = [], here = [] } = Object.groupBy(Object.entries(state), ([name]) =>
          name in then.stand ? 'after' : 'here'
        ),
        holdsOf = one => boxOf(one, one.path === node.path ? box : holdsOf(above.get(one)), undefined, isBegun(one)),
        /** What the skin of a prefab has to hold what other files add to the node with which that begins. */
        insideOf = one => at(isBegun(one) ? `${one.path}|inside` : one.path);
      if (then.stand.anchor) delete place.anchor;
      return make(
        node,
        `ui.view(${use(names.get(source.file).name)}, `,
        {
          ...{ name: calledIn(node), ...place, ...Object.fromEntries(here) },
          collapse: stateOf(node, undefined, box).collapse
        },
        {
          key: `${node.path}|view`,
          first: [{ key: source.root.path, options: Object.fromEntries(after) }, ...changes]
            .filter(one => Object.keys(one.options).length)
            .map(one => `${boxAt(one.key, partAt(one.key))}.set(${object(one.options)});`),
          parts: added.map(child => ({
            ...itemOf(child, holdsOf(above.get(child))),
            under: insideOf(above.get(child))
          })),
          aside: asideOf(node, box, look, { ...place, ...then.stand })
        }
      );
    }

    /* The box of all that, which is there already. */

    const control = buttonIn(top) ?? partOf(top, 'cc.Slider'),
      isFilled =
        control || partOf(top, 'cc.EditBox') || partOf(top, 'cc.Mask')?.props.type === 0 || areas.has(top.path),
      around = { isElastic: [true, true] },
      box = isScene ? { ...boxOf(top, around), ...around } : boxOf(top, around),
      look = lookOf(top),
      items = [];
    /** The key of what fills the box, if that is a part of its own, and along which sides the box is as long as what it holds. */
    let inner,
      grows = box.flow?.grows ?? [];
    if (isFilled) {
      // What it is besides a box fills it.
      const key = `${top.path}|${control?.type ?? 'inside'}`,
        still = { pos: [0, 0, 0], scale: [1, 1, 1], euler: [0, 0, 0], opacity: 255, active: true },
        item = itemOf({ ...top, ...still }, { size: top.size, anchor: top.anchor, ...around }),
        // It needs its point only to grow around it.
        { anchor } = pressed.has(top.path) ? item.options : {},
        renamed = text => text.replaceAll(at(top.path), at(key));
      // What a layout makes longer has no length of its own, and has the box around it go with it.
      grows = isScene ? [] : grows.map((one, i) => one && !(SIDES[i].length in item.options));
      const full = said({ width: grows[0] ? undefined : FULL.width, height: grows[1] ? undefined : FULL.height });
      // The box around it stands where the node stood, and has the name of the node.
      for (const name of [...PLACE, 'name']) delete item.options[name];
      if (item.make === 'ui.box(' && !item.note && ![...Object.keys(item.options), ...item.first, ...item.after].length)
        items.push(...item.parts);
      else {
        layers.add((inner = key));
        items.push({
          ...{
            ...item,
            key,
            name: control ? engineTypeOf(control).slice(3) : 'inside',
            options: { ...(anchor && { anchor, left: '0', top: '0' }), ...full, ...item.options }
          },
          ...{ first: item.first.map(renamed), after: item.after.map(renamed) },
          parts: item.parts.map(one => (one.under ? { ...one, under: renamed(one.under) } : one))
        });
        // The layers of a map are asked of what fills the box, and not of the box.
        for (const [path, text] of special) special.set(path, renamed(text));
      }
    } else {
      const own = { key: top.path, options: {}, after: [] },
        key = `${top.path}|${look?.type}`,
        { kids, lines, parts } = layersOf(top, key),
        children = [
          ...itemsIn(
            kids.filter(child => !beside.includes(child)),
            box,
            key
          ),
          ...parts
        ],
        shows = look && layerOf(top, look, box.flow);
      shows?.first.push(...lines);
      items.push(...(shows ? holding(shows, look, children) : children));
      noteRest(top);
      cut(top, own, true);
      tail.push(...own.after);
    }
    // What stands beside the canvases goes by the corner of the screen at the bottom left.
    for (const child of beside) items.push(itemOf(child, { size: top.size, anchor: [0, 0], isElastic: [true, true] }));

    /** The node where the prefab begins that a skin of its own shows, and that a node came with. */
    function viewOver(node) {
      for (let one = node; one; one = above.get(one)) {
        if (views.has(one.path)) return one;
        // What has a number was put there in this file.
        if (typeof one.id === 'number') return undefined;
      }
    }

    /* What plays the animations of the nodes, by the names that these have in the code. */

    const players = [...nodes.values()].filter(node => clipsOf(node).length > 0 && !viewOver(node)),
      autoOf = node => {
        const { playOnLoad, defaultClip } = partOf(node, 'cc.Animation').props;
        return playOnLoad && clips.has(defaultClip?.asset) ? defaultClip.asset : undefined;
      },
      isLong = node => clipsOf(node).length > 1 || autoOf(node),
      plays = players.map(node => {
        const ids = clipsOf(node),
          ways = new Set(['', ...ids.flatMap(id => Object.keys(clips.get(id).tracks))]),
          partFor = way => {
            const { path: place } = below(node, way) ?? {};
            if (!place) return 'undefined';
            // Its box moves, and what shows it changes.
            return looks.has(place) && ids.some(id => changesLook(clips.get(id).tracks[way] ?? {}))
              ? `[${at(place)}, ${at(looks.get(place))}]`
              : at(place);
          },
          play = (id, parts, more = '') =>
            `${use('playClip')}(${use('clips')}, ${use(clipWords.get(id))}, ${parts}${more})`,
          key = `${node.path}|cc.Animation`;
        const entries = [...ways].map(way => [way, partFor(way)]);
        let parts = object(Object.fromEntries(entries));
        if (isLong(node)) {
          const word = claim(taken, players.filter(isLong).length > 1 ? `${node.name}-parts` : 'parts'),
            // A compiler takes two in brackets for a list of any length, unless it is told.
            hasPairs = entries.some(([, one]) => one.startsWith('['));
          tail.push(`const ${word} = ${parts}${hasPairs ? ' as const' : ''};`);
          parts = word;
        }
        // It begins when it is first seen, and all has its place by then.
        if (autoOf(node))
          tail.push(`${use('frame')}.add({ start: () => ${play(autoOf(node), parts)} }, ${at(node.path)});`);
        const calls = ids.map(id => [
          clipWords.get(id),
          `(options?: ${use('ClipOptions')}) => ${play(id, parts, ', options')}`
        ]);
        special.set(key, object(Object.fromEntries(calls)));
        return { key, calls, isKnown: node !== top && calls.length === 1 && autoOf(node) !== undefined };
      }),
      flow = isFilled ? undefined : box.flow,
      share = [top.anchor[0], 1 - top.anchor[1]];
    return {
      ...{ nodes, above, top, isScene, items, tail, special, layers, views, viewOver, plays, shown, told, taken, flow },
      ...{ choices, handed, inner },
      natural: said({
        width: grows[0] ? undefined : number(top.size[0]),
        height: grows[1] ? undefined : number(top.size[1])
      }),
      stand: said(
        {
          anchor: isMiddle(top) ? undefined : `[${top.size.map((one, i) => number(one * share[i])).join(', ')}]`,
          ...{ ...turnOf(top), ...stateOf(top, look?.isOff ? undefined : look) }
        },
        UNSAID
      )
    };
  }
  const partsKnown = new Map();
  function partsIn(tree) {
    if (!partsKnown.has(tree)) partsKnown.set(tree, partsOf(tree));
    return partsKnown.get(tree);
  }

  function writeSkin(tree) {
    const own = names.get(tree.file),
      { nodes, above, top, isScene, items, tail, special, layers, views, viewOver, ...more } = partsIn(tree),
      { plays, shown, told, taken, flow, choices, handed, inner, ...box } = more,
      here = [...nodes.values()].filter(node => !viewOver(node));

    /* What was filled in for the scripts. */

    /** Of what came with a prefab, only what is not as it is there. */
    const filled = [...nodes.values()].flatMap(node => {
      const view = viewOver(node),
        others = view && differenceIn(node, view).parts;
      return scriptsOf(node).flatMap(({ part, props }) => {
        const changed = others ? (others.find(one => one.part === part)?.changed ?? []) : Object.keys(props);
        return { node, part, props: Object.entries(props).filter(([name]) => changed.includes(name)) };
      });
    });
    const keyOf = ({ node: place, part = '' }) => {
      const key = `${place}|${part}`,
        view = viewOver(nodes.get(place));
      if (part === 'inside' && place === top.path) return inner ?? place;
      // A script that stands on a prefab has a use for all that the prefab gives back.
      if (view)
        return view.path === place && !/^(?:(?:cc|sp|dragonBones)\.|inside$)/.test(part) ? `${place}|view` : key;
      return layers.has(key) || special.has(key) ? key : place;
    };
    /** What stands beside the function, by the scripts that it is for, and what the skin gives back to each of them. */
    const constants = new Map(),
      groups = [];
    for (const { node, part, props } of [
      ...filled,
      ...here.flatMap(node =>
        node.parts
          .filter(
            part =>
              FOR_SCRIPTS.test(part.type) ||
              (missingIn(part) && (!part.type.startsWith('cc.') || part.type === 'cc.TiledMap'))
          )
          .map(part => ({ node, part, props: Object.entries(part.props) }))
      )
    ]) {
      const [parts, rest] = [true, false].map(isPart =>
        props
          .filter(([, value]) => refsIn(value).length > 0 === isPart)
          .map(([name, value]) => [name, valueOf(value, { keyOf, shown, isLost: part.type === ARMATURE })])
          .filter(([, text]) => text !== undefined)
      );
      if (parts.length) groups.push({ node, entries: parts });
      if (rest.length && !usual.has(part.type))
        constants.set(part.type, [...(constants.get(part.type) ?? []), { node, entries: rest }]);
    }

    /* What the skin gives back: what each script was given, under the names that it has there, and what can be used. */

    /** What the skin of a control has made for itself, which nothing outside of that can reach. */
    const within = new Set(
        items
          .flatMap(inOrder)
          .flatMap(({ inside }) => (inside?.parts ?? []).flatMap(inOrder))
          .map(one => one.key)
      ),
      isIn = (node, outer) => node === outer || node.path.startsWith(`${outer.path}/`) || outer === tree.root,
      leading = groups.filter(one => groups.every(other => isIn(other.node, one.node))),
      back = [],
      isGiven = key => back.some(({ text }) => meantIn(text).some(one => one.keys.includes(key))),
      // A layer of a map has no name in the code, so it goes by that of its node.
      nameOf = key => (special.has(key) && nodes.has(key) ? wordOf(nodes.get(key).name) : undefined),
      give = (key, name = nameOf(key)) => isGiven(key) || back.push({ name, text: at(key) });
    for (const { node, entries } of leading) {
      if (node !== top && node !== tree.root) give(keyOf({ node: node.path }));
      for (const [name, text] of entries) back.push({ name, text });
    }
    for (const { node, entries } of groups)
      if (!leading.some(one => one.node === node))
        back.push({
          name: wordOf(node.name),
          text: object({ node: at(keyOf({ node: node.path })), ...Object.fromEntries(entries) })
        });
    for (const node of here) {
      const control = node.parts.find(part => part.enabled && CONTROL.test(engineTypeOf(part))),
        key = control ? keyOf({ node: node.path, part: control.type }) : node.path;
      // Characters and maps are of no use without code.
      for (const part of [ARMATURE, MAP].flatMap(type => partOf(node, type) ?? []))
        if (!missingIn(part)) give(keyOf({ node: node.path, part: part.type }));
      // The box itself is known to who asks for it.
      if (key === top.path || within.has(key)) continue;
      if (control || node.parts.some(part => part.script) || (partOf(node, 'cc.Graphics') && !partOf(node, 'cc.Mask')))
        give(key);
    }
    // What shows nothing and holds nothing is there for the code to fill.
    for (const { key, make, options, parts, inside } of items.flatMap(inOrder)) {
      const isEmpty = make === 'ui.box(' ? !key.includes('|') : /picture\(/.test(make) && !options.picture;
      if (isEmpty && !parts.length && !inside && !within.has(key)) give(key);
    }
    for (const key of handed) give(key);
    // The only clip of a node that begins by itself is of no use to code. Of several it plays the others.
    for (const { key, calls, isKnown } of plays)
      if (!isKnown && !isGiven(key)) back.push(...calls.map(([name, text]) => ({ name, text })));
    for (const [place, { file }] of views) if (skinOf(file).isGiving) give(`${place}|view`);

    /** Under which name others find what they ask for. */
    const returned = new Map(),
      asks = [...asked.get(tree.file)].flatMap(one => {
        const [way, part] = one.split('|'),
          node = nodes.get(top.path + way);
        return node ? [{ way, part, node, key: keyOf({ node: node.path, part }) }] : [];
      });
    for (const { node, part, key } of asks) {
      if (key === top.path || back.some(one => one.text === at(key))) continue;
      const word = wordOf(part ? `${node.name}-${part.replace(/^.*\./, '')}` : node.name);
      back.push({ name: special.has(key) || viewOver(node) ? word : undefined, text: at(key) });
    }

    /* The code. */

    /** The names that the scripts have for parts: a part has the first of them. */
    const called = new Map();
    for (const [name, text] of [...leading, ...groups].flatMap(one => one.entries)) {
      const [one, ...more] = meantIn(text);
      if (one && !more.length && text === at(one.keys[0]) && !special.has(one.keys[0]) && !called.has(one.keys[0]))
        called.set(one.keys[0], name);
    }
    const find = key => {
        const [place, part = ''] = key.split('|'),
          view = viewOver(nodes.get(place));
        if (!view || part === 'view') return undefined;
        const its = skinOf(views.get(view.path).file).returned,
          way = place.slice(view.path.length);
        return {
          view: `${view.path}|view`,
          name: its.get(`${way}|${part}`) ?? its.get(`${way}|`) ?? (way === '' ? 'root' : undefined)
        };
      },
      constantTexts = [...constants.values()].flat().flatMap(one => one.entries.map(([, text]) => text)),
      { lines, entries, refs, used } = codeOf({
        ...{ top: top.path, items, tail, back, special, called, taken, find, trace },
        hint: say(
          'A row or a column puts things in its middle, on whole units, and an edge may go by a share of its box. These stand beside that.',
          '横排和竖排会把东西放在正中的整数位置上，边也可能按盒子的比例来放。下面这些要偏开一点。'
        ),
        lost: key =>
          teller(told)(
            { path: key.replace(/\|.*$/, '') },
            'A script or an animation asks for it, and there is no part for it',
            '有脚本或动画要用，但这里没有对应的部件'
          )
      });
    for (const { way, part, node, key } of asks) {
      const name = key === top.path ? 'root' : [...entries].find(([, one]) => one.text === at(key))?.[0];
      returned.set(`${way}|${part}`, name);
      if (key === node.path) returned.set(`${way}|`, name);
    }

    /* What is said above it. */

    const taps = here.flatMap(node =>
        node.parts.flatMap(({ type, props }) =>
          Object.entries(props).flatMap(([prop, value]) =>
            [value]
              .flat()
              .filter(one => one?.method)
              .map(({ part, method, data }) => {
                const name = refs.get(keyOf({ node: node.path, part: type })) ?? node.name;
                return `${name}${prop === 'clickEvents' ? '' : `.${prop}`} → ${part}.${method}${data ? `(${quote(data)})` : ''}`;
              })
          )
        )
      ),
      // The box of a scene stands for the only canvas in it too, and steps know that by its name.
      title = [top.name, tree.root.name].find(name => sought.has(name)),
      widget = partOf(top, 'cc.Widget'),
      held = Object.assign({}, ...SIDES.map(side => widget && heldBy(widget, side))),
      isFull = held.width === "'100%'" && held.height === "'100%'",
      [right, down] = [top.pos[0], -top.pos[1]].map(one => number(one)),
      notes = [
        ...new Set(
          filled
            .filter(one => !usual.has(one.part.type) && !viewOver(one.node))
            .map(({ part: { type, script } }) =>
              say(`Script: ${type}, ${script.file}.`, `脚本：${type}（${script.file}）。`)
            )
        ),
        ...(isScene
          ? []
          : isFull
            ? [say('It fills what it is put in.', '它铺满所在的盒子。')]
            : Object.keys(held).length
              ? [say(`It is held by the edges of its box: ${object(held)}.`, `它贴着所在盒子的边：${object(held)}。`)]
              : right !== '0' || down !== '0'
                ? [
                    say(
                      `Unless code puts it elsewhere it stands at ${right}, ${down} from the middle.`,
                      `代码没有另外摆放时，它离正中 ${right}、${down}。`
                    )
                  ]
                : []),
        ...(taps.length ? [say(`Taps: ${taps.join('; ')}.`, `点按：${taps.join('；')}。`)] : [])
      ],
      constantLines = [...constants].flatMap(([type, list]) => {
        const word = type
            .replace(/^.*\./, '')
            .replace(/(?<=[\p{Ll}\d])(?=\p{Lu})/gu, '_')
            .toUpperCase(),
          objects = list.map(({ entries }) => object(Object.fromEntries(entries))),
          // The others are as their own prefab says.
          isEach =
            new Set(objects).size > 1 ||
            filled.some(one => one.part.type === type && !list.some(({ node }) => node === one.node)),
          rows = {};
        for (const [i, { node }] of list.entries()) {
          const name = wordOf(node.name);
          rows[name in rows ? `${name}${i + 1}` : name] = objects[i];
        }
        return [
          `/** ${say(`What the editor has for ${type}.`, `编辑器里填给 ${type} 的。`)} */`,
          wrapped(`export const ${word} = ${isEach ? object(rows) : objects[0]} as const;`, 0).replaceAll(TAKEN, ''),
          ''
        ];
      }),
      taking = Map.groupBy(new Set([...used, ...namesIn(constantTexts)]), word => known.get(word).file),
      imports = [...taking]
        .map(([file, all]) => {
          const place = path.posix.relative(path.posix.dirname(own.file), file),
            listed = all.sort().map(word => {
              const { name } = known.get(word);
              return `${word === 'ClipOptions' ? 'type ' : ''}${name}${name === word ? '' : ` as ${word}`}`;
            });
          return `import { ${listed.join(', ')} } from '${place.startsWith('.') ? '' : './'}${place}.ts';`;
        })
        .sort();
    for (const [text, all] of told) {
      const list = [...all].map(one => `\`${one}\``);
      problems.push({ skin: tree.file, text: say(`${text}: ${list.join(', ')}`, `${text}：${list.join('、')}`) });
    }
    return {
      ...{ returned, isGiving: entries.size > 0 },
      ...{ path: `${own.file}.ts`, name: own.name, skin: tree.file },
      ...{ pictures: [...shown.pictures], fonts: [...shown.fonts], actors: [...shown.actors], maps: [...shown.maps] },
      text: [
        `// ${say(`Made from ${tree.file}.`, `由 ${tree.file} 生成。`)}`,
        "import type { SkinBox, SkinUi } from '@egret/2d';",
        ...[...imports, '', ...constantLines],
        ...(choices.size
          ? [
              `/** ${say('How many of these were made. What is chosen in one leaves the others alone.', '这个界面做过几份。每份的单选组名不同，在这份里选，不会动到别的。')} */`,
              ...['let copies = 0;', '']
            ]
          : []),
        ...(notes.length ? ['/**', ...notes.map(one => ` * ${one.replaceAll('*/', '* /')}`), ' */'] : []),
        `export function ${own.name}(${lines.join().includes('ui') ? 'ui' : '_ui'}: SkinUi, root: SkinBox) {`,
        ...[
          title ? `root.name ||= ${quote(title)};` : '',
          Object.keys(box.natural).length ? `root.natural(${object(box.natural)});` : '',
          Object.keys(box.stand).length ? `root.place(${object(box.stand)});` : '',
          flow ? `root.arrange(${object(flow.options)});` : '',
          ...[...choices].map(([place, word], i) => {
            const name = `${tree.name}${place.slice(tree.root.path.length)}`.replace(/[`\\$]/g, '\\$&');
            return `const ${word} = \`${name} \${${i ? '' : '++'}copies}\`;`;
          })
        ]
          .filter(Boolean)
          .map(line => wrapped(line, 1)),
        ...[...lines, '}', '']
      ].join('\n')
    };
  }
  const written = new Map();
  function skinOf(file) {
    if (!written.has(file)) written.set(file, writeSkin(files.get(file)));
    return written.get(file);
  }

  return {
    files: trees.map(({ file }) => {
      const { returned, isGiving, ...skin } = skinOf(file);
      return skin;
    }),
    ...{ names, problems },
    /** What steps ask for by a name that no node has. */
    strangers: [...sought].filter(name => !trees.some(tree => isThere(tree.root, name)))
  };
}
