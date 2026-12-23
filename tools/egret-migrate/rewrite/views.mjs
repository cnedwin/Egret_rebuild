// SPDX-License-Identifier: Apache-2.0
/**
 * Writes a skin as code of Egret 7: a function that puts pictures, words and controls in a box and gives back those
 * that have a name. The file reads as if written by hand, and the game owns it from then on.
 */
import path from 'node:path';
import { eachNode } from './skins.mjs';

/** Words that JavaScript keeps for itself. */
export const KEYWORDS =
  'break case catch class const continue debugger default delete do else enum export extends false finally for function if implements import in instanceof interface let new null package private protected public return static super switch this throw true try typeof var void while with yield await async of arguments eval undefined NaN Infinity'.split(
    ' '
  );
const RESERVED = new Set([...KEYWORDS, ...'ui root data state selected empty show look update'.split(' ')]);
const posix = file => file.split(path.sep).join('/');
const lower = word => word.replace(/^[A-Z]+(?=[A-Z][a-z])|^[A-Z]+$|^[A-Z]/, one => one.toLowerCase());
const upper = word => word[0].toUpperCase() + word.slice(1);
/** The last word of the name of a class, or of the file of a skin that has none. */
const plain = name =>
  name
    .replace(/\.exml$/, '')
    .replace(/^.*[./]/, '')
    .replace(/(?<=.)Skin$/, '');
const identifier = word => {
  const made = word.replace(/[^\w$]+(\w)?/g, (_, next) => (next ?? '').toUpperCase()).replace(/^(?=\d)/, '_') || 'part';
  return RESERVED.has(made) ? made + '_' : made;
};

/** Code that stands as it is among values. */
class Code {
  constructor(text) {
    this.text = text;
  }
}
const code = text => new Code(text);
const quote = text =>
  "'" + text.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '') + "'";
const COLOR = /color$/i;
function valueText(value, name = '') {
  if (value instanceof Code) return value.text;
  if (typeof value === 'string') return quote(value);
  if (typeof value === 'number' && COLOR.test(name)) return '0x' + (value >>> 0).toString(16).padStart(6, '0');
  if (Array.isArray(value)) return '[' + value.map(one => valueText(one)).join(', ') + ']';
  if (value && typeof value === 'object') return objectText(value);
  return String(value);
}
const keyText = key => (/^[A-Za-z_$][\w$]*$/.test(key) ? key : quote(key));
const objectText = object => {
  const list = Object.entries(object).filter(([, value]) => value !== undefined);
  return list.length ? '{ ' + list.map(([key, value]) => entryText(key, value)).join(', ') + ' }' : '{}';
};
const entryText = (key, value) => {
  const text = valueText(value, key);
  return text === key ? key : `${keyText(key)}: ${text}`;
};
/** A statement, broken over lines when it is long. */
function statement(indent, before, object, after) {
  const pad = '  '.repeat(indent),
    one = pad + before + objectText(object) + after;
  if (one.length <= 118) return one;
  const lines = [];
  let line = pad + '  ';
  for (const [key, value] of Object.entries(object)) {
    if (value === undefined) continue;
    const words = entryText(key, value) + ', ';
    if (line.trim() && line.length + words.length > 119) {
      lines.push(line.trimEnd());
      line = pad + '  ';
    }
    line += words;
  }
  lines.push(line.trimEnd().replace(/,$/, ''));
  return [pad + before + '{', ...lines, pad + '}' + after].join('\n');
}

const PLACE = {
  x: 'x',
  y: 'y',
  left: 'left',
  right: 'right',
  top: 'top',
  bottom: 'bottom',
  horizontalCenter: 'centerX',
  verticalCenter: 'centerY',
  width: 'width',
  height: 'height',
  minWidth: 'minWidth',
  minHeight: 'minHeight',
  maxWidth: 'maxWidth',
  maxHeight: 'maxHeight',
  rotation: 'rotation',
  alpha: 'alpha',
  visible: 'visible',
  name: 'name'
};
/** What needs no word about it: marks of the editor, what Egret 7 does by itself, and what is read in a place of its own. */
const SILENT =
  /^(?:locked|touchEnabled|touchChildren|touchThrough|includeInLayout|cacheAsBitmap|pixelHitTest|smoothing|multiline|scrollEnabled|useVirtualLayout|percentWidth|percentHeight|scaleX|scaleY|skewX|skewY|anchorOffsetX|anchorOffsetY|mask|borderColor|backgroundColor)$/;

/** Where a node stands, in the words of the new place. */
function placeOf(props) {
  const place = {};
  for (const [name, value] of Object.entries(props)) if (PLACE[name]) place[PLACE[name]] = value;
  if (props.percentWidth !== undefined) place.width = `${props.percentWidth}%`;
  if (props.percentHeight !== undefined) place.height = `${props.percentHeight}%`;
  let { scaleX = 1, scaleY = 1, skewX = 0, skewY = 0 } = props;
  const { anchorOffsetX = 0, anchorOffsetY = 0 } = props;
  // Half a turn of one axis alone is how many skins mirror a part.
  if (Math.abs(skewX % 360) === 180) (scaleY = -scaleY), (skewX = 0);
  if (Math.abs(skewY % 360) === 180) (scaleX = -scaleX), (skewY = 0);
  if (skewX % 360 !== 0 || skewY % 360 !== 0) place.skew = [skewX, skewY];
  if (scaleX !== 1 || scaleY !== 1) place.scale = scaleX === scaleY ? scaleX : [scaleX, scaleY];
  if (anchorOffsetX !== 0 || anchorOffsetY !== 0) place.anchor = [anchorOffsetX, anchorOffsetY];
  if (place.x === 0) delete place.x;
  if (place.y === 0) delete place.y;
  if (place.alpha === 1) delete place.alpha;
  if (place.visible === true) delete place.visible;
  if (props.includeInLayout === false) place.loose = true;
  return place;
}

const WORDS = {
  text: 'text',
  size: 'size',
  textColor: 'color',
  bold: 'bold',
  italic: 'italic',
  stroke: 'stroke',
  strokeColor: 'strokeColor',
  textAlign: 'align',
  verticalAlign: 'verticalAlign',
  lineSpacing: 'lineSpacing',
  wordWrap: 'wordWrap',
  fontFamily: 'fontFamily'
};
const SHAPE = {
  fillColor: 'color',
  fillAlpha: 'opacity',
  strokeColor: 'strokeColor',
  strokeAlpha: 'strokeAlpha',
  strokeWeight: 'stroke'
};
const picked = (props, names) => {
  const made = {};
  for (const [from, to] of Object.entries(names)) if (props[from] !== undefined) made[to] = props[from];
  return made;
};
/** Words stand on the left and at the top unless they say one of these: Egret 5 took every other word for that. */
const aligned = words => {
  if (!/^(?:center|right)$/.test(words.align)) delete words.align;
  if (!/^(?:middle|bottom)$/.test(words.verticalAlign)) delete words.verticalAlign;
  return words;
};
const ACROSS = {
    center: 'center',
    middle: 'center',
    right: 'end',
    bottom: 'end',
    justify: 'stretch',
    contentJustify: 'grow'
  },
  /** Along a line, and in the cells of a grid, nothing grows with its content. */
  { contentJustify, ...ALONG } = ACROSS;

/** A layout element of EXML in the words of a box. */
function layoutOf(slot, notes, say = en => en) {
  if (!slot?.kind || slot.kind === 'BasicLayout') return {};
  const { kind, props } = slot,
    made = {};
  const pads = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'].map(
    side => props[side] ?? props.padding ?? 0
  );
  if (pads.some(Boolean)) made.padding = pads.every(one => one === pads[0]) ? pads[0] : pads;
  if (kind === 'HorizontalLayout' || kind === 'VerticalLayout') {
    const down = kind === 'VerticalLayout';
    Object.assign(made, { layout: down ? 'column' : 'row', gap: props.gap ?? 6 });
    made.justify = ALONG[down ? props.verticalAlign : props.horizontalAlign];
    made.align = ACROSS[down ? props.horizontalAlign : props.verticalAlign];
  } else if (kind === 'TileLayout') {
    const gap = props.horizontalGap ?? 6,
      rowGap = props.verticalGap ?? 6;
    Object.assign(made, { layout: 'grid', gap, rowGap: rowGap === gap ? undefined : rowGap });
    made.columns = props.requestedColumnCount;
    made.rows = props.requestedRowCount;
    if (props.orientation === 'columns') made.down = true;
    if (props.columnWidth !== undefined || props.rowHeight !== undefined)
      made.cell = [props.columnWidth ?? code('undefined'), props.rowHeight ?? code('undefined')];
    made.justify = ALONG[props.horizontalAlign ?? 'justify'];
    made.align = ALONG[props.verticalAlign ?? 'justify'];
    made.spread = { justifyUsingGap: 'gaps', justifyUsingWidth: 'cells' }[props.columnAlign];
    made.spreadRows = { justifyUsingGap: 'gaps', justifyUsingHeight: 'cells' }[props.rowAlign];
  } else {
    notes.push(
      say(
        `${kind} is a layout of the game's own. A row stands in its place.`,
        `${kind} 是游戏自己写的布局，先按横排处理。`
      )
    );
    made.layout = code(`'row' /* ${kind} */`);
  }
  for (const key of Object.keys(made)) if (made[key] === undefined) delete made[key];
  return made;
}

/** The controls of a skin: which call makes them and which of their properties it takes. */
const CONTROLS = {
  Button: { call: 'button', takes: { label: 'text', icon: 'icon', enabled: 'enabled' } },
  ToggleButton: { call: 'toggle', takes: { label: 'text', icon: 'icon', enabled: 'enabled', selected: 'on' } },
  CheckBox: { call: 'toggle', takes: { label: 'text', icon: 'icon', enabled: 'enabled', selected: 'on' } },
  ToggleSwitch: { call: 'toggle', takes: { label: 'text', icon: 'icon', enabled: 'enabled', selected: 'on' } },
  RadioButton: {
    call: 'radio',
    takes: { label: 'text', icon: 'icon', enabled: 'enabled', groupName: 'group', value: 'value', selected: 'on' }
  },
  HSlider: {
    call: 'slider',
    takes: { minimum: 'min', maximum: 'max', value: 'value', snapInterval: 'step', enabled: 'enabled' }
  },
  VSlider: {
    call: 'slider',
    takes: { minimum: 'min', maximum: 'max', value: 'value', snapInterval: 'step', enabled: 'enabled' },
    adds: { vertical: true }
  },
  ProgressBar: { call: 'bar', takes: { minimum: 'min', maximum: 'max', value: 'value', snapInterval: 'step' } },
  TextInput: {
    call: 'input',
    takes: {
      text: 'text',
      prompt: 'prompt',
      maxChars: 'maxLength',
      restrict: 'restrict',
      enabled: 'enabled',
      displayAsPassword: 'password',
      textColor: 'color'
    }
  },
  Component: { call: 'box', takes: {} },
  Panel: { call: 'box', takes: {} }
};
const LISTS = ['List', 'DataGroup', 'TabBar'];
/** The properties that are carried over, by their names in EUI. */
const KNOWN = {
  Label: Object.keys(WORDS),
  EditableText: [...Object.keys(WORDS), 'prompt', 'promptColor', 'maxChars', 'restrict', 'displayAsPassword'],
  BitmapLabel: ['font', 'text', 'letterSpacing', 'lineSpacing', 'textAlign', 'verticalAlign'],
  Image: ['source', 'scale9Grid', 'fillMode', 'blendMode'],
  Rect: [...Object.keys(SHAPE), 'ellipseWidth', 'ellipseHeight'],
  ...Object.fromEntries(
    LISTS.map(kind => [
      kind,
      [
        'dataProvider',
        'itemRenderer',
        'itemRendererSkinName',
        'selectedIndex',
        'requireSelection',
        'allowMultipleSelection'
      ]
    ])
  ),
  Scroller: ['skinName', 'scrollPolicyH', 'scrollPolicyV', 'bounces'],
  ...Object.fromEntries(['HScrollBar', 'VScrollBar'].map(kind => [kind, ['skinName', 'autoVisibility']])),
  ViewStack: ['selectedIndex'],
  ...Object.fromEntries(
    Object.entries(CONTROLS).map(([kind, { takes }]) => [
      kind,
      [...Object.keys(takes), 'skinName', 'slideDuration', 'direction', 'currentState', 'title']
    ])
  )
};
/** Whether a part takes touches by itself. */
const isTouched = ({ kind, custom }) =>
  custom !== undefined ||
  kind === 'Scroller' ||
  LISTS.includes(kind) ||
  (CONTROLS[kind] !== undefined && !/^(?:box|bar)$/.test(CONTROLS[kind].call));
/** Of the properties, what a part is told once, and not anew in each state. */
const ONCE =
  /^(?:skinName|itemRenderer\w*|selectedIndex|requireSelection|allowMultipleSelection|scrollPolicy[HV]|bounces|autoVisibility|slideDuration|direction|title|mask)$/;
/** What may stand in a node as elements. */
const SLOTS = ['skinName', 'itemRendererSkinName', 'layout', 'viewport', 'items'];
/** What EUI does by itself, where a skin says it all the same. */
const USUAL = { border: false, background: false, liveDragging: true, scrollV: 1 };
/** What a value that comes later is called when a part is told of it. */
const LATER = Object.assign({}, PLACE, SHAPE, WORDS, ...Object.values(CONTROLS).map(one => one.takes), {
  source: 'picture',
  dataProvider: 'items',
  selectedIndex: 'selected'
});
/** What a motion changes of a part, where that has another name now. */
const MOVED = { ...PLACE, source: 'picture', textColor: 'color', label: 'text', selected: 'isOn' };
/** The curves of motions that the engine knows by the names they had, and those that it does not. */
const EASES = /^(?:linear|(?:quad|cubic|quart|sine|back)(?:In|Out|InOut)|(?:elastic|bounce)Out)$/,
  KIT_EASES = /^(?:(?:quint|circ)(?:In|Out|InOut)|(?:elastic|bounce)(?:In|InOut))$/;
/** What a control calls the parts of its skin that it works with, by their names in EUI. */
const BUTTON = { labelDisplay: 'label', iconDisplay: 'icon' };
const ROLES = {
  ...Object.fromEntries(
    ['Button', 'ToggleButton', 'CheckBox', 'ToggleSwitch', 'RadioButton', 'ItemRenderer'].map(kind => [kind, BUTTON])
  ),
  ...Object.fromEntries(['HSlider', 'VSlider'].map(kind => [kind, { trackHighlight: 'fill' }])),
  ProgressBar: { thumb: 'fill', labelDisplay: 'label' },
  TextInput: { textDisplay: 'text', promptDisplay: 'prompt' },
  Scroller: { horizontalScrollBar: 'barX', verticalScrollBar: 'barY' }
};
const THEMED = [
  'Button',
  'ToggleButton',
  'CheckBox',
  'ToggleSwitch',
  'RadioButton',
  'HSlider',
  'VSlider',
  'ProgressBar',
  'TextInput',
  'Scroller',
  'Panel',
  'ItemRenderer',
  'HScrollBar',
  'VScrollBar'
];
const PRESSED = ['up', 'down', 'disabled'];
/** What can be chosen. Where its skin has no look of its own for that, it looks pressed. */
const CHOSEN = new Set(['ToggleButton', 'CheckBox', 'ToggleSwitch', 'RadioButton', 'ItemRenderer']);
/** The states that a control asks its skin for. */
const ASKED = {
  ...Object.fromEntries(
    ['Button', 'ToggleButton', 'CheckBox', 'ToggleSwitch', 'RadioButton', 'ItemRenderer', 'HSlider', 'VSlider'].map(
      kind => [kind, PRESSED]
    )
  ),
  TextInput: ['normal', 'disabled']
};

/**
 * A picture or a shape that nobody sees and that takes touches: it keeps them from what lies below it. One too small for
 * a finger only keeps others apart.
 */
const isVeil = ({ kind, props, states, binds }) =>
  (kind === 'Rect' || kind === 'Image') &&
  props.touchEnabled !== false &&
  !(props.width < 24 || props.height < 24) &&
  !Object.values(states ?? {}).some(state => 'alpha' in state || 'fillAlpha' in state) &&
  !binds?.alpha &&
  (props.alpha === 0 ||
    (kind === 'Rect' && props.fillAlpha === 0 && !(props.strokeWeight > 0 && props.strokeAlpha !== 0)));

/** What reaches out of its box takes touches there itself, as it did in EUI: the box ends before. */
const sticksOut = ({ kind, props }) =>
  (kind === 'Image' || kind === 'Rect' || (kind === 'Group' && props.touchThrough !== true)) &&
  props.touchEnabled !== false &&
  ['x', 'y', 'left', 'right', 'top', 'bottom'].some(side => props[side] < 0);

/** Visits the nodes of a skin, but not those of a skin that is written inside of it. */
const eachOwn = (skin, visit) =>
  eachNode(skin, (node, path) => {
    if (path.every(one => one.kind)) visit(node);
  });
/** What the skin of a row reads of its item: `name` for `{data.name}`, and no name for `{data}`, the item itself. */
function readsOf(skin) {
  const found = new Set();
  eachOwn(skin, ({ binds }) => {
    for (const from of Object.values(binds ?? {}))
      for (const [, name = ''] of from.replace(/'[^']*'|"[^"]*"/g, '').matchAll(/(?<![\w$])data\b(?:\.([\w$]+))?/g))
        found.add(name);
  });
  return [...found];
}

/**
 * `skins` maps the class of each skin to what `readSkin` gave. `themeOf(name)` gives the skin class that the theme has
 * for a class, and `nameOf(name)` the class of a skin that is asked for by its class or its file. `picture(name)` tells
 * `{ id, width, height, slice }` of a picture, and `controls` maps the classes of the game that skins use to `{ file, name,
 * base }`, the last being the class of EUI that they go back to. `wornBy` maps the skins that the code of the game puts on
 * a control to the kind of that control. `freePlace(file)` tells where a file may stand beside what is there already,
 * `usual` how words look of which a skin does not say it, and `say(en, zh)` picks the language of the notes.
 */
export function createViews({
  skins,
  themeOf,
  nameOf = name => name,
  picture,
  font = name => name,
  controls = new Map(),
  wornBy = new Map(),
  folder = 'src/skins',
  freePlace = file => file,
  usual = {},
  trace = false,
  say = en => en
}) {
  const names = new Map(),
    /** Which control wears a skin, and the skins of which it is known what wears them. */
    roles = new Map(),
    worn = new Set(),
    problems = [],
    used = { pictures: new Set(), fonts: new Set(), controls: new Map() };
  const taken = new Set();
  for (const [name, skin] of skins) {
    const base = lower(plain(name)),
      inside = posix(skin.file ?? '')
        .replace(/^.*?(?:eui_skins|skins)\//, '')
        .split('/')
        .slice(0, -1);
    let made = identifier(base).replace(/_$/, '');
    // On some systems a file name is the same in large and small letters.
    for (let i = 2; taken.has(made.toLowerCase()); i++) made = identifier(base) + i;
    taken.add(made.toLowerCase());
    names.set(name, { name: made + 'Skin', file: freePlace([folder, ...inside, upper(made)].join('/')) });
  }
  const functions = new Set([...names.values()].map(one => one.name));

  // Which control wears a skin decides what the parts in it are called.
  const wear = (asked, kind) => {
    const name = typeof asked === 'string' ? nameOf(asked) : undefined;
    if (name === undefined) return;
    worn.add(name);
    if (ROLES[kind] && !roles.has(name)) roles.set(name, kind);
  };
  for (const [name, kind] of wornBy) wear(name, kind);
  /** The skins of rows by whether a tap can choose the row. */
  const rows = { chosen: new Set(), shown: new Set() };
  const visit = node => {
    const kind = node.custom ? controls.get(node.custom)?.base : node.kind;
    wear(node.props?.skinName, kind);
    for (const row of [node.props?.itemRendererSkinName, ...(node.choices ?? []).map(one => one.skin)])
      if (typeof row === 'string')
        wear(row, 'ItemRenderer'), rows[kind === 'DataGroup' ? 'shown' : 'chosen'].add(nameOf(row));
    if (node.slots?.skinName && ROLES[kind]) node.slots.skinName.role = kind;
    if (node.slots?.itemRendererSkinName) node.slots.itemRendererSkinName.role = 'ItemRenderer';
    if (!node.custom && (kind === 'Label' || kind === 'EditableText')) node.props = { ...usual, ...node.props };
    for (const slot of Object.values(node.slots ?? {}))
      for (const one of [slot].flat()) if (one && typeof one === 'object') visit(one);
    for (const child of node.children ?? []) visit(child);
  };
  for (const skin of skins.values()) visit(skin);
  // The code may ask for the others: the theme says which control each is for, or it looks like that of a button.
  for (const kind of THEMED) wear(themeOf(`eui.${kind}`), kind);
  for (const [name, { states = [], parts }] of skins)
    if (
      !worn.has(name) &&
      states.includes('up') &&
      (states.includes('down') || states.includes('disabled')) &&
      parts.some(part => BUTTON[part])
    )
      roles.set(name, states.some(one => one.endsWith('AndSelected')) ? 'ToggleButton' : 'Button');
  for (const kind of Object.keys(ROLES)) wear(themeOf(`eui.${kind}`), kind);

  /** The functions that give back `show`, because their skin looks different in its states, as `file#name`. */
  const shows = new Set();

  function writeSkin(className, skin) {
    const own = names.get(className),
      notes = [],
      imports = new Map(),
      helpers = [],
      pictures = new Set(),
      fonts = new Set(),
      // The game asks for the parts by their names, so it is the functions that make way.
      taken = new Set([own.name, ...skin.parts.map(identifier)]);
    const claim = wanted => {
      let made = wanted;
      for (let i = 2; taken.has(made); i++) made = wanted + i;
      taken.add(made);
      return made;
    };
    const importFrom = (file, name) => {
      let from = posix(path.relative(path.dirname(own.file), file)) + '.ts';
      if (!from.startsWith('.')) from = './' + from;
      const list = imports.get(from) ?? imports.set(from, new Map()).get(from);
      return list.get(name) ?? list.set(name, claim(name)).get(name);
    };
    /** The function of another skin, brought here. */
    const skinCall = (name, line) => {
      const other = names.get(nameOf(name));
      if (!other) {
        // Such a control shows nothing.
        notes.push(
          say(
            `Line ${line} asks for the skin ${name}, which the project does not have.`,
            `第 ${line} 行要用的皮肤 ${name} 不在工程里。`
          )
        );
        return code('() => ({})');
      }
      return Object.assign(code(other === own ? other.name : importFrom(other.file, other.name)), {
        id: `${other.file}#${other.name}`
      });
    };
    const body = writeBody(own.name, skin, {
      claim,
      importFrom,
      skinCall,
      notes,
      helpers,
      pictures,
      fonts,
      file: own.file,
      trace
    });
    const lines = [...imports]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(
        ([from, list]) =>
          `import { ${[...list]
            .map(([name, made]) => (name === made ? name : `${name} as ${made}`))
            .sort()
            .join(', ')} } from '${from}';`
      );
    const text = [
      `// Made from ${path.basename(skin.file ?? className)}.`,
      `import type { SkinBox, SkinUi } from '@egret/2d';`,
      ...lines,
      '',
      ...helpers.flatMap(one => [one, '']),
      body
    ].join('\n');
    for (const note of notes) problems.push({ skin: className, text: note });
    for (const one of pictures) used.pictures.add(one);
    for (const one of fonts) used.fonts.add(one);
    return {
      path: own.file + '.ts',
      name: own.name,
      skin: className,
      pictures: [...pictures],
      fonts: [...fonts],
      text: text + '\n'
    };
  }

  function writeBody(name, skin, context) {
    const { notes, trace } = context,
      role = skin.role ?? roles.get(skin.class),
      parts = ROLES[role] ?? {},
      idOf = id => identifier(parts[id] ?? id),
      lines = [],
      known = new Set(),
      /** What a control calls its own parts. Another part of that name gets a number, also when it comes first. */
      kept = new Set(),
      returned = [],
      changing = [],
      bound = [],
      masked = [],
      /** The parts that have a name, as `{ kind, variable }`. */
      byId = new Map();
    const fresh = wanted => {
      const base = identifier(wanted);
      let made = base;
      for (let i = 2; known.has(made) || kept.has(made) || functions.has(made); i++) made = base + i;
      known.add(made);
      return made;
    };
    eachOwn(skin, ({ id }) => void (parts[id] && kept.add(idOf(id))));
    const nameOfPart = id => {
      const wanted = idOf(id);
      if (known.has(wanted) || (kept.has(wanted) && !parts[id])) return fresh(wanted);
      known.add(wanted);
      return wanted;
    };
    // A button writes its own label and icon there, also when it has none: nobody ever saw what stands in the skin, unless a state changes it.
    if (parts === BUTTON && role !== 'ItemRenderer')
      eachNode(skin, ({ id, props, states }) => {
        const own = { labelDisplay: 'text', iconDisplay: 'source' }[id];
        if (own && !Object.values(states ?? {}).some(state => own in state)) delete props[own];
      });
    const states = skin.states ?? [];
    const pairs = suffix => states.some(state => state.endsWith(suffix));
    const isChosen =
      CHOSEN.has(role) &&
      states.includes('up') &&
      states.includes('down') &&
      (rows.chosen.has(skin.class) || !rows.shown.has(skin.class));
    const flag = pairs('AndSelected') || isChosen ? 'AndSelected' : pairs('WithPrompt') ? 'WithPrompt' : undefined,
      flagName = flag === 'AndSelected' ? 'selected' : 'empty',
      own = flag ? states.map(state => (state.endsWith(flag) ? state.slice(0, -flag.length) : state)) : states,
      // A control asks for the states that it knows, also where the skin leaves them out. The game chooses among others.
      isAsked = ASKED[role]?.some(base => own.includes(base)) ?? false,
      bases = [...new Set([...own, ...(isAsked ? ASKED[role] : [])])];
    /** The state that is drawn when a base state is asked for, with its flag up or not: the first one for any that is missing. */
    const drawn = (base, up) => {
      if (up && states.includes(base + flag)) return base + flag;
      const wanted = !up ? base : flag === 'WithPrompt' ? undefined : base === 'disabled' ? base : 'down';
      return states.includes(wanted) ? wanted : states[0];
    };
    const cases = states.length
      ? bases.flatMap(base => (flag ? [false, true] : [false]).map(up => ({ base, up, state: drawn(base, up) })))
      : [];

    /** A condition that holds in these cases and in no other. */
    function condition(wanted) {
      const holds = list => list.map(base => `state === ${quote(base)}`).join(' || ');
      if (!flag) return holds(wanted.map(one => one.base));
      const on = bases.filter(base => wanted.some(one => one.base === base && one.up)),
        off = bases.filter(base => wanted.some(one => one.base === base && !one.up)),
        both = on.filter(base => off.includes(base)),
        onlyOn = on.filter(base => !both.includes(base)),
        onlyOff = off.filter(base => !both.includes(base));
      if (on.length === bases.length && off.length === 0) return flagName;
      if (off.length === bases.length && on.length === 0) return '!' + flagName;
      const parts = [];
      if (both.length) parts.push(holds(both));
      if (onlyOn.length)
        parts.push(
          onlyOn.length === bases.length - both.length
            ? flagName
            : `(${flagName} && ${onlyOn.length > 1 ? `(${holds(onlyOn)})` : holds(onlyOn)})`
        );
      if (onlyOff.length)
        parts.push(
          onlyOff.length === bases.length - both.length
            ? '!' + flagName
            : `(!${flagName} && ${onlyOff.length > 1 ? `(${holds(onlyOff)})` : holds(onlyOff)})`
        );
      return parts.join(' || ').replace(/^\((.*)\)$/, (whole, inside) => (parts.length === 1 ? inside : whole));
    }
    /** What a property is in each state, as one expression. */
    function choose(valueIn, key) {
      const groups = [];
      for (const one of cases) {
        const text = valueText(valueIn(one.state), key),
          group = groups.find(other => other.text === text);
        if (group) group.cases.push(one);
        else groups.push({ text, cases: [one] });
      }
      groups.sort((a, b) => a.cases.length - b.cases.length);
      const last = groups.pop();
      if (groups.length === 1) {
        // The shorter condition, and none that begins with a no.
        const one = condition(groups[0].cases),
          other = condition(last.cases);
        if (one.startsWith('!') || (other.length < one.length && !other.startsWith('!')))
          return `${other} ? ${last.text} : ${groups[0].text}`;
      }
      return groups.map(group => `${condition(group.cases)} ? ${group.text} : `).join('') + last.text;
    }
    const isBoolean = text => /^(?:true|false)$/.test(text);

    /** The names of pictures are the ids of their slots. */
    const pictureOf = source => {
      if (source === '' || source === undefined || source === null) return undefined;
      const known = picture(String(source));
      if (!known) {
        notes.push(say(`The picture ${source} is not in the project.`, `图片 ${source} 不在工程里。`));
        return String(source);
      }
      context.pictures.add(known.id);
      return known.id;
    };
    /** `scale9Grid` holds the middle; a picture of Egret 7 names the widths of its edges. */
    const sliceOf = (grid, source) => {
      const known = source === undefined ? undefined : picture(String(source));
      if (!grid) return undefined;
      const [x, y, width, height] = grid;
      // Nobody knows how large it is, so the borders are for whoever finds the picture.
      if (!known?.width) return code(`undefined /* its middle stretches: x ${x}, y ${y}, ${width} by ${height} */`);
      return [x, y, Math.max(0, known.width - x - width), Math.max(0, known.height - y - height)];
    };
    /** Properties as options of the call that makes the part. `from` holds the values of one state. */
    function optionsOf(node, props) {
      const { kind } = node,
        place = placeOf(props);
      if (kind === 'Image') {
        const slice = sliceOf(props.scale9Grid, props.source),
          same = slice && Array.isArray(slice) && picture(String(props.source))?.slice?.join() === slice.join();
        return {
          picture: pictureOf(props.source),
          ...place,
          slice: same ? undefined : slice,
          fill: { repeat: 'repeat', clip: 'clip' }[props.fillMode],
          blend: props.blendMode === 'normal' ? undefined : props.blendMode
        };
      }
      if (kind === 'Label' || kind === 'EditableText') {
        const words = aligned(picked(props, WORDS));
        if (kind === 'Label') return { ...place, ...words };
        return {
          ...place,
          ...words,
          ...picked(props, {
            prompt: 'prompt',
            promptColor: 'promptColor',
            maxChars: 'maxLength',
            restrict: 'restrict',
            displayAsPassword: 'password'
          }),
          lines: props.multiline || undefined
        };
      }
      if (kind === 'BitmapLabel') {
        if (props.font) context.fonts.add(font(props.font));
        return {
          font: props.font && font(props.font),
          ...place,
          ...aligned(
            picked(props, {
              text: 'text',
              letterSpacing: 'letterSpacing',
              lineSpacing: 'lineSpacing',
              textAlign: 'align',
              verticalAlign: 'verticalAlign'
            })
          )
        };
      }
      if (kind === 'Rect') {
        const shape = picked(props, SHAPE);
        shape.color ??= 0;
        if (shape.opacity === 1) delete shape.opacity;
        if (!shape.stroke) for (const key of ['stroke', 'strokeColor', 'strokeAlpha']) delete shape[key];
        else shape.strokeColor ??= 0x444444;
        const { ellipseWidth = 0, ellipseHeight = ellipseWidth } = props;
        if (ellipseWidth || ellipseHeight)
          shape.radius = ellipseWidth === ellipseHeight ? ellipseWidth / 2 : [ellipseWidth / 2, ellipseHeight / 2];
        return { ...place, ...shape };
      }
      if (node.custom) {
        // What the control goes back to says which properties have new names; its own keep theirs.
        const base = controls.get(node.custom)?.base,
          known = KNOWN[base];
        const own = Object.entries(props).filter(
          ([name]) => !PLACE[name] && !SILENT.test(name) && !known?.includes(name)
        );
        return {
          ...(known ? optionsOf({ ...node, custom: undefined, kind: base }, props) : place),
          ...Object.fromEntries(own)
        };
      }
      const control = CONTROLS[kind];
      if (!control) return place;
      const taken = picked(props, control.takes);
      if (typeof taken.icon === 'string') taken.icon = pictureOf(taken.icon);
      if (taken.enabled === true) delete taken.enabled;
      if (taken.on === false) delete taken.on;
      if (kind === 'RadioButton') taken.group ??= 'radioGroup';
      if (kind === 'HSlider' || kind === 'VSlider') {
        if (taken.max === undefined) taken.max = 10;
        if (taken.min === 0) delete taken.min;
        if (props.slideDuration !== undefined) taken.seconds = props.slideDuration / 1000;
      }
      if (kind === 'ProgressBar') {
        taken.max ??= 100;
        // It goes by whole numbers whatever the most is, which the code of the game may set to 1 later.
        taken.step ??= 1;
        if (taken.min === 0) delete taken.min;
        taken.seconds = props.slideDuration === undefined ? 0.5 : props.slideDuration / 1000;
        taken.from = { rtl: 'right', ttb: 'top', btt: 'bottom' }[props.direction];
      }
      return { ...place, ...taken, ...control.adds };
    }

    /** Whether a property is one that the control of the game has by itself: it goes to the control, not to its box. */
    const isOwn = (node, name) =>
      node.custom !== undefined &&
      !PLACE[name] &&
      !SILENT.test(name) &&
      !KNOWN[controls.get(node.custom)?.base]?.includes(name);
    /** What sets properties of a part later. */
    const setText = (node, values) => {
      const all = new Set([node.props, ...Object.values(node.states ?? {})].flatMap(Object.keys)),
        list = Object.entries(values),
        own = list.filter(([name]) => (all.has(name) || node.binds?.[name]) && isOwn(node, name)),
        rest = list.filter(one => !own.includes(one)),
        asked = used.controls.get(node.custom);
      for (const [name, value] of own) {
        asked.changed.add(name);
        if (!asked.props.has(name))
          asked.props.set(
            name,
            node.props[name] ??
              Object.values(node.states ?? {}).find(state => state[name] !== undefined)?.[name] ??
              value
          );
      }
      return [
        ...(rest.length ? [statement(2, `${node.variable}.set(`, Object.fromEntries(rest), ');')] : []),
        ...(own.length
          ? [statement(2, `${node.variable.replace(/\.root$/, '')}.set(`, Object.fromEntries(own), ');')]
          : [])
      ];
    };

    /** The skin of a control: its own, one written inside of it, or that of the theme. */
    function skinFor(node, slot = 'skinName', kind = node.kind) {
      const inside = node.slots?.[slot];
      if (inside) {
        const own = context.claim(lower(identifier((node.id ?? kind) + (slot === 'skinName' ? 'Skin' : 'Item')))),
          at = context.helpers.push('') - 1;
        context.helpers[at] = writeBody(own, inside, { ...context, trace: false }).replace(/^export /, '');
        return Object.assign(code(own), { id: `${context.file}#${own}` });
      }
      const named = node.props[slot];
      if (typeof named === 'string') return context.skinCall(named, node.line);
      if (slot !== 'skinName') return undefined;
      const themed = themeOf(node.custom ? node.custom : `eui.${kind}`);
      // A control without a skin shows nothing.
      return themed
        ? context.skinCall(themed, node.line)
        : THEMED.includes(kind) && kind !== 'Scroller'
          ? code('() => ({})')
          : undefined;
    }

    const at = (indent, text) => lines.push('  '.repeat(indent) + text);
    const inLine = (node, en, zh) => notes.push(say(`Line ${node.line}: ${en}`, `第 ${node.line} 行：${zh}`));
    /** What a list is told: the skin of its rows, how they stand and what is selected. */
    function listOptions(node, kind, indent) {
      const { selectedIndex, requireSelection, allowMultipleSelection } = node.props,
        usual =
          kind === 'TabBar'
            ? {
                kind: 'HorizontalLayout',
                props: { gap: 0, horizontalAlign: 'justify', verticalAlign: 'contentJustify' }
              }
            : { kind: 'VerticalLayout', props: { gap: 0, horizontalAlign: 'contentJustify' } };
      // The rows in a skin are there to be seen in the editor of EUI, and many of them are empty.
      const row = node.slots?.itemRendererSkinName ?? skins.get(nameOf(String(node.props.itemRendererSkinName))),
        reads = row ? readsOf(row) : [],
        held = node.slots?.items ?? [],
        items = held.filter(item => reads.every(name => name in item));
      if (items.length < held.length)
        inLine(
          node,
          `rows that stand in the skin itself lack what a row shows (${reads.map(name => name || 'data').join(', ')}). They are left out.`,
          `皮肤里自带的行缺少行皮肤要显示的内容（${reads.map(name => name || 'data').join('、')}），没有带过来。`
        );
      if (node.choices)
        at(
          indent,
          `// The original picks the skin of a row by its item: ${node.choices.map(one => `${names.get(one.skin).name} for ${plain(one.row)}`).join(', ')}. Say it with \`itemFor\`.`
        );
      return {
        ...{
          item: skinFor(node, 'itemRendererSkinName', 'ItemRenderer'),
          ...layoutOf(node.slots?.layout ?? usual, notes, say)
        },
        ...{
          items: items.length ? items : undefined,
          selected: selectedIndex,
          needsSelection: requireSelection || undefined
        },
        ...{ several: allowMultipleSelection || undefined, selects: kind === 'DataGroup' ? false : undefined }
      };
    }
    /** Which ways an area scrolls. */
    const scrollOptions = ({ props: { scrollPolicyH, scrollPolicyV, bounces } }) => ({
      horizontal: scrollPolicyH === 'off' ? false : undefined,
      vertical: scrollPolicyV === 'off' ? false : undefined,
      bounce: bounces === false ? false : undefined
    });
    /** Puts what a scroll area shows in its content. */
    function fillScroll(node, area, path, indent) {
      const [viewport, ...others] = [...[node.slots?.viewport ?? []].flat(), ...node.children];
      if (viewport?.kind === 'Group' && !viewport.custom) {
        // The group that is scrolled is the content itself.
        let holder = `${area}.content`;
        if (viewport.id !== undefined) {
          const own = nameOfPart(viewport.id);
          at(indent, `const ${own} = ${holder};`);
          returned.push(own);
          byId.set(viewport.id, { kind: 'Group', variable: own });
          holder = own;
        }
        viewport.variable = holder;
        if (trace) at(indent, `ui.trace?.(${holder}, '${path}.0', root);`);
        const layout = layoutOf(viewport.slots?.layout, notes, say);
        if (Object.keys(layout).length) lines.push(statement(indent, `${holder}.arrange(`, layout, ');'));
        viewport.children.forEach((child, index) => writeNode(child, holder, `${path}.0.${index}`, indent));
      } else if (viewport) {
        // Whatever it says of its own size and place, it is as large as the window.
        const {
          x,
          y,
          width,
          height,
          left,
          right,
          top,
          bottom,
          percentWidth,
          percentHeight,
          horizontalCenter,
          verticalCenter,
          ...props
        } = viewport.props;
        writeNode({ ...viewport, props }, `${area}.content`, `${path}.0`, indent);
      }
      others.forEach((child, index) => writeNode(child, `${area}.content`, `${path}.${index + 1}`, indent));
    }
    /** Tells of what a node says that no rule carries over. What a class of the game has besides goes to its control. */
    function tell(node) {
      const known = KNOWN[node.kind] ?? [],
        isKnown = !node.custom && (KNOWN[node.kind] || node.kind === 'Group'),
        isLost = (name, value) =>
          isKnown && !PLACE[name] && !SILENT.test(name) && !known.includes(name) && value !== USUAL[name],
        lost = [
          ...Object.keys(node.slots ?? {}).filter(name => !SLOTS.includes(name)),
          ...Object.entries(node.props)
            .filter(([name, value]) => isLost(name, value))
            .map(([name]) => name),
          ...Object.entries(node.states ?? {}).flatMap(([state, props]) =>
            Object.entries(props)
              .filter(([name, value]) => isLost(name, value) || (isKnown && ONCE.test(name)))
              .map(([name]) => `${name}.${state}`)
          )
        ];
      if (lost.length)
        inLine(
          node,
          `${node.kind} says ${lost.join(', ')}, which is not carried over.`,
          `${node.kind} 的 ${lost.join('、')} 没有转换。`
        );
    }
    const skinned = node =>
      node.slots?.skinName !== undefined ||
      typeof node.props.skinName === 'string' ||
      themeOf(`eui.${node.kind}`) !== undefined;
    function writeNode(node, parent, path, indent = 1) {
      // What every state says alike is there from the beginning.
      const options = optionsOf(node, { ...node.props, ...node.states?.[states[0]] }),
        id = node.id && idOf(node.id);
      if (node.solid || (role === undefined && (isVeil(node) || sticksOut(node)))) options.solid = true;
      // What a state changes is said once, where the states are told apart.
      const stated = new Set();
      const slot = ['Group', 'Skin', 'List', 'DataGroup', 'TabBar'].includes(node.kind)
          ? node.slots?.layout
          : undefined,
        inStates = [node.states, slot?.states].some(
          one => one && Object.keys(one).some(state => states.includes(state))
        );
      // A layout may change with the state as well.
      const layoutIn = state => ({ ...slot, props: { ...slot.props, ...slot.states[state] } }),
        optionsIn = state => ({
          ...optionsOf(node, { ...node.props, ...node.states?.[state] }),
          ...(slot?.states && layoutOf(layoutIn(state), [], say))
        });
      if (slot?.states) node.slots.layout = layoutIn(states[0]);
      const present = state =>
          node.only ? node.only.includes(state) : node.except ? !node.except.includes(state) : true,
        comesAndGoes = !states.every(present);
      if (inStates || comesAndGoes) {
        const each = Object.fromEntries(states.map(state => [state, optionsIn(state)]));
        const keys = new Set(Object.values(each).flatMap(Object.keys));
        for (const key of keys)
          if (new Set(states.map(state => valueText(each[state][key], key))).size > 1) stated.add(key);
        if (comesAndGoes) stated.add('visible');
        const changes = {};
        for (const key of stated) {
          const expression =
            key === 'visible'
              ? choose(state => present(state) && (each[state].visible ?? true) !== false, key)
              : choose(state => (each[state][key] === undefined ? code('undefined') : each[state][key]), key);
          changes[key] = code(
            key === 'visible' && isBoolean(expression)
              ? expression
              : expression
                  .replace(/^(.*) \? true : false$/, '$1')
                  .replace(/^(.*) \? false : true$/, (_, test) => negate(test))
          );
          delete options[key];
        }
        if (comesAndGoes) options.collapse = true;
        if (stated.size) changing.push({ node, changes });
      }
      for (const [property, from] of Object.entries(node.binds ?? {})) bound.push({ node, property, from });
      tell(node);
      const { mask, touchEnabled, touchChildren } = node.props,
        control = node.custom ? undefined : CONTROLS[node.kind];
      // A control takes touches by itself. One that only shows something, or that stands in such a box, is told not to.
      const still = [];
      if (touchEnabled === false && control && isTouched(node)) still.push('touchEnabled');
      if (touchChildren === false && !control)
        eachNode(node, one => void (still.length || !isTouched(one) || still.push('touchChildren')));
      if (mask !== undefined) masked.push(node);
      const referred =
        id !== undefined ||
        stated.size > 0 ||
        node.binds !== undefined ||
        node.children.length > 0 ||
        mask !== undefined ||
        still.length > 0 ||
        ['Scroller', 'Group', 'ViewStack', 'Skin'].includes(node.kind);
      const guess = () => {
        const { props, kind } = node;
        if (kind === 'Image' && props.source)
          return lower(identifier(String(props.source).replace(/^.*\/|_(?:png|jpg)$|\.\w+$/g, '')));
        return (
          {
            Image: 'picture',
            Label: 'words',
            Rect: 'shape',
            Group: 'group',
            BitmapLabel: 'digits',
            Scroller: 'scroll',
            List: 'list',
            DataGroup: 'list',
            ViewStack: 'pages'
          }[kind] ?? lower(identifier(node.custom ? plain(node.custom) : kind))
        );
      };
      const hasPlace = node.kind === 'Group' && !node.children.length && !id && !stated.size && mask === undefined;
      const needsName = (referred && !hasPlace) || trace;
      let variable;
      if (needsName) variable = node.variable = id === undefined ? fresh(guess()) : nameOfPart(node.id);
      const boxed =
        node.custom !== undefined || ((node.kind === 'Component' || node.kind === 'Panel') && skinned(node));
      // A control works with the part itself, not with what a control of the game gives back.
      if (id !== undefined)
        returned.push(boxed && parts[node.id] ? `${variable}: ${variable}.root` : variable),
          byId.set(node.id, { kind: node.kind, variable });
      const make = (call, object) => {
        lines.push(
          statement(indent, `${variable ? `const ${variable} = ` : ''}${call}(`, { in: code(parent), ...object }, ');')
        );
        if (trace) at(indent, `ui.trace?.(${variable}, '${path}', root);`);
        for (const what of still) at(indent, `${variable}.${what} = false;`);
      };
      const inside = (children, holder) =>
        children.forEach((child, index) => writeNode(child, holder, `${path}.${index}`, indent));

      if (node.custom) {
        if (!used.controls.has(node.custom)) {
          const called = upper(identifier(plain(node.custom)));
          used.controls.set(node.custom, {
            ...(controls.get(node.custom) ?? { name: 'create' + called, file: freePlace('src/controls/' + called) }),
            props: new Map(),
            changed: new Set(),
            skinned: false
          });
        }
        const { skinName, itemRendererSkinName, ...rest } = options,
          asked = used.controls.get(node.custom),
          { base } = asked;
        for (const [key, value] of Object.entries(rest))
          if (value !== undefined && !asked.props.has(key)) asked.props.set(key, value);
        const skinned =
          node.slots?.skinName || typeof node.props.skinName === 'string'
            ? skinFor(node, 'skinName', plain(node.custom))
            : undefined;
        if (skinned) asked.skinned = true;
        const holds = LISTS.includes(base)
          ? listOptions(node, base, indent)
          : base === 'Scroller'
            ? scrollOptions(node)
            : base === 'ViewStack'
              ? { selected: node.props.selectedIndex }
              : layoutOf(node.slots?.layout, notes, say);
        lines.push(
          statement(
            indent,
            `${variable ? `const ${variable} = ` : ''}${context.importFrom(asked.file, asked.name)}(ui, `,
            { in: code(parent), ...(skinned ? { skin: skinned } : {}), ...rest, ...holds },
            ');'
          )
        );
        // A control of the game gives back what it can do, and the box around it as `root`.
        if (variable) node.variable = `${variable}.root`;
        if (id !== undefined) byId.set(node.id, { kind: base, variable: node.variable });
        if (trace) at(indent, `ui.trace?.(${node.variable}, '${path}', root);`);
        if (base === 'Scroller') fillScroll(node, node.variable, path, indent);
        else inside(node.children, node.variable);
        return;
      }
      switch (node.kind) {
        case 'Image':
          return make('ui.picture', options);
        case 'Label':
          return make('ui.label', options);
        case 'EditableText':
          return make('ui.field', options);
        case 'BitmapLabel':
          return make('ui.digits', options);
        case 'Rect':
          return make('ui.shape', options);
        case 'Group':
        case 'Skin': {
          make('ui.box', {
            ...options,
            ...layoutOf(node.slots?.layout, notes, say),
            clip: node.props.scrollEnabled || undefined
          });
          inside(node.children, variable);
          return;
        }
        case 'Scroller':
          make('ui.scroll', { ...options, skin: skinFor(node), ...scrollOptions(node) });
          return fillScroll(node, variable, path, indent);
        case 'List':
        case 'DataGroup':
        case 'TabBar': {
          const list = listOptions(node, node.kind, indent);
          return make(node.kind === 'TabBar' ? 'ui.tabs' : 'ui.list', { ...options, ...list });
        }
        case 'ViewStack':
          make('ui.pages', { ...options, selected: node.props.selectedIndex });
          inside(node.children, variable);
          return;
        case 'HScrollBar':
        case 'VScrollBar': {
          const skin = skinFor(node);
          return make('ui.scrollBar', {
            ...options,
            skin,
            vertical: node.kind === 'VScrollBar' || undefined,
            stays: node.props.autoVisibility === false ? true : undefined
          });
        }
        default: {
          if (!control) {
            inLine(
              node,
              `${node.kind} has no counterpart. An empty box stands in its place.`,
              `${node.kind} 没有对应的控件，先放了一个空盒子。`
            );
            make('ui.box', options);
            return inside(node.children, variable);
          }
          if (control.call !== 'box') return make(`ui.${control.call}`, { ...options, skin: skinFor(node) });
          const skin = skinFor(node);
          if (!skin) make('ui.box', options);
          else {
            // What a skin makes: its parts by name, and the box around them as `root`.
            variable ??= fresh(id ?? guess());
            node.variable = `${variable}.root`;
            if (id !== undefined) byId.set(node.id, { kind: node.kind, variable: node.variable });
            lines.push(
              statement(indent, `const ${variable} = ui.view(${skin.text}, `, { in: code(parent), ...options }, ');')
            );
            if (trace) at(indent, `ui.trace?.(${node.variable}, '${path}', root);`);
            const worn = node.slots?.skinName ?? skins.get(nameOf(node.props.skinName ?? themeOf(`eui.${node.kind}`)));
            if (typeof node.props.title === 'string' && worn?.parts?.includes('titleDisplay'))
              at(indent, `${variable}.titleDisplay.set({ text: ${quote(node.props.title)} });`);
            // A look that its skin does not have is the first one.
            const lookIn = state =>
                [node.states?.[state]?.currentState, node.props.currentState].find(one => one !== undefined),
              look = state => (worn.states.includes(lookIn(state)) ? lookIn(state) : worn.states[0]);
            if (shows.has(skin.id)) {
              if (states.some(state => node.states?.[state]?.currentState !== undefined))
                changing.push({
                  node,
                  changes: {},
                  look: !flag && states.every(state => look(state) === state) ? 'state' : choose(look, '')
                });
              else if (node.props.currentState) at(indent, `${variable}.show(${quote(look())});`);
            }
          }
          return inside(node.children, node.variable ?? variable);
        }
      }
    }
    const negate = test =>
      /^[\w.]+$/.test(test)
        ? '!' + test
        : /^!\w+$/.test(test)
          ? test.slice(1)
          : /^state === '\w+'$/.test(test)
            ? test.replace('===', '!==')
            : `!(${test})`;

    // The size of the skin is that of its box where nothing else decides.
    // A skin that says it by state keeps what its first state says, for nothing measures it again when the state changes.
    const natural = picked(
      { ...skin.props, ...(skin.changes?.[states[0]] ?? {}) },
      {
        width: 'width',
        height: 'height',
        minWidth: 'minWidth',
        minHeight: 'minHeight',
        maxWidth: 'maxWidth',
        maxHeight: 'maxHeight'
      }
    );
    if (Object.keys(natural).length) lines.push(statement(1, 'root.natural(', natural, ');'));
    const rootLayout = layoutOf(skin.slots?.layout, notes, say);
    if (Object.keys(rootLayout).length) lines.push(statement(1, 'root.arrange(', rootLayout, ');'));
    if (skin.solid && role === undefined) at(1, 'root.solid = true;');
    skin.children.forEach((child, index) => writeNode(child, 'root', String(index)));
    // What masks a part may come after it.
    for (const node of masked) {
      const mask = byId.get(node.props.mask);
      if (mask?.kind === 'Rect') at(1, `${node.variable}.mask = ${mask.variable};`);
      else
        inLine(
          node,
          `the mask ${node.props.mask} is no rectangle and is not carried over.`,
          `遮罩 ${node.props.mask} 不是矩形，没有转换。`
        );
    }

    const tail = [];
    if (changing.length) {
      const list = bases.map(quote).join(' | ');
      const inner = [];
      for (const { node, changes, look } of changing)
        inner.push(
          ...setText(node, changes),
          ...(look ? [`    ${node.variable.replace(/\.root$/, '')}.show(${look});`] : [])
        );
      const signature = `state: ${list}${flag ? `, ${flagName} = false` : ''}`,
        // A control would ask such a skin for states it does not have. The game chooses among its own.
        shown = ASKED[role] && !isAsked ? 'look' : 'show';
      lines.push(
        shown === 'show'
          ? '  /** Its look in each state. */'
          : '  /** Its look in each of the states that the game itself puts it in. */',
        `  function ${shown}(${signature}): void {`,
        ...inner,
        '  }'
      );
      const first =
        typeof skin.props.currentState === 'string' && bases.includes(skin.props.currentState)
          ? skin.props.currentState
          : bases[0];
      lines.push(`  ${shown}(${quote(first)});`);
      tail.push(shown);
      if (shown === 'show') shows.add(`${context.file}#${name}`);
    }
    if (bound.length) {
      const inner = [];
      const typeOf = (property, kind) =>
        /^(?:source|icon)$/.test(property) || (property === 'text' && /^(?:TextInput|EditableText)$/.test(kind))
          ? 'string'
          : /^(?:visible|enabled|selected)$/.test(property)
            ? 'boolean'
            : /^(?:text|label)$/.test(property)
              ? 'string | number'
              : property === 'dataProvider'
                ? 'readonly unknown[]'
                : 'number';
      /** What the data looks like: the paths that are read of it, as a tree. */
      const shape = { fields: new Map(), type: undefined };
      const reach = (names, kind) => {
        let at = shape;
        for (const name of names)
          at = at.fields.get(name) ?? at.fields.set(name, { fields: new Map(), type: undefined }).get(name);
        at.type = at.type === undefined || at.type === 'string | number' ? kind : at.type;
      };
      const shapeText = ({ fields, type }) =>
        fields.size
          ? `{ ${[...fields].map(([field, one]) => `readonly ${field}: ${shapeText(one)}`).join('; ')} }`
          : (type ?? 'unknown');
      for (const { node, property, from } of bound) {
        const part = byId.get(from);
        if (property === 'dataProvider' && part?.kind === 'ViewStack') {
          at(1, `${node.variable}.pages = ${part.variable};`);
          continue;
        }
        const target = isOwn(node, property) ? property : LATER[property];
        if (!target || byId.has(from.split('.')[0])) {
          inLine(
            node,
            `${property} follows {${from}}. Set it where that changes.`,
            `${property} 绑定了 {${from}}，请在它变化的地方设置。`
          );
          continue;
        }
        // Words in quotes are no names. Two names in a row may only be numbers.
        const pieces = from.split(/('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")/),
          kind = pieces.some((text, index) => index % 2 === 0 && /[\w$]\s*\+\s*[A-Za-z_$]/.test(text))
            ? 'number'
            : 'string | number';
        const expression = pieces
          .map((text, index) =>
            index % 2
              ? text
              : text.replace(
                  /(?<![\w$.])(?:this\.)?(?:hostComponent\.)?((?:[A-Za-z_$][\w$]*\.)*[A-Za-z_$][\w$]*)/g,
                  (whole, chain) => {
                    if (/^(?:true|false|null|undefined)$/.test(chain)) return whole;
                    const names = chain.split('.');
                    if (names[0] === 'data') names.shift();
                    reach(names, whole === from ? typeOf(property, node.kind) : kind);
                    return ['data', ...names].join('.');
                  }
                )
          )
          .join('');
        inner.push(...setText(node, { [target]: code(expression) }));
      }
      if (inner.length) {
        lines.push(
          '  /** Shows what it is given. */',
          `  function update(data: ${shapeText(shape)}): void {`,
          ...inner,
          '  }'
        );
        tail.push('update');
      }
    }
    for (const motion of skin.motions ?? []) {
      const made = fresh(motion.id ?? 'motion');
      const steps = motion.items.flatMap(item => {
        const target = item.target === undefined ? 'root' : byId.get(item.target)?.variable;
        if (target === undefined) {
          // Nothing moves, in the older version as well.
          inLine(
            motion,
            `nothing in the skin is called ${item.target}, which a motion names.`,
            `动画要动的 ${item.target} 不在这份皮肤里。`
          );
          return [];
        }
        // What goes round but takes no time did nothing in Egret 5, and the engine refuses the whole motion for it.
        if (item.loop && !item.steps.some(step => step.do !== 'set' && step.ms > 0)) return [];
        const texts = item.steps.flatMap(step => stepTexts(step, { ...context, pictureOf }));
        return [`    [${target}, [${texts.join(', ')}]${item.loop ? ', { loop: true }' : ''}]`];
      });
      lines.push(
        steps.length ? `  const ${made} = ui.motion([\n${steps.join(',\n')}\n  ]);` : `  const ${made} = ui.motion([]);`
      );
      returned.push(made);
    }
    const out = [...returned, ...tail];
    lines.push(out.length ? wrapReturn(out) : '  return {};');
    return `export function ${name}(ui: SkinUi, root: SkinBox) {\n${lines.join('\n')}\n}`;
  }
  /** A step of a motion. Numbers move; colours and what is no number are there when its time is over. */
  const stepTexts = ({ do: does, props = {}, ms = 0, ease }, { importFrom, pictureOf }) => {
    const moving = {},
      others = {},
      steps = [];
    for (const [key, value] of Object.entries(props)) {
      const name = MOVED[key] ?? key,
        moves = does !== 'set' && typeof value === 'number' && !/^(?:color|text)$/.test(name);
      (moves ? moving : others)[name] = name === 'picture' ? pictureOf(value) : value;
    }
    if (Object.keys(moving).length) {
      // The kit has the curves of Egret 5 that the engine has no name for. An unknown name was none there either.
      const curve = EASES.test(ease)
        ? ease
        : KIT_EASES.test(ease)
          ? code(`${importFrom('src/kit/motion', 'easeOf')}(${quote(ease)})`)
          : undefined;
      steps.push({ to: moving, seconds: ms / 1000, ease: curve });
    } else if (does !== 'set') steps.push({ wait: ms / 1000 });
    if (Object.keys(others).length) steps.push({ to: others });
    return steps.map(objectText);
  };
  const wrapReturn = list => {
    const one = `  return { ${list.join(', ')} };`;
    if (one.length <= 118) return one;
    const lines = [];
    let line = '    ';
    for (const name of list) {
      if (line.length + name.length > 116) {
        lines.push(line.trimEnd());
        line = '    ';
      }
      line += name + ', ';
    }
    return ['  return {', ...lines, line.trimEnd().replace(/,$/, ''), '  };'].join('\n');
  };

  // Which skins look different by state is known once all are written. Those that show another in one of its states are
  // written again after that.
  const asks = skin => {
    let found = false;
    eachNode(
      skin,
      node =>
        void (found ||= [node.props, ...Object.values(node.states ?? {})].some(
          props => props?.currentState !== undefined
        ))
    );
    return found;
  };
  const written = new Map([...skins].map(([name, skin]) => [name, writeSkin(name, skin)]));
  for (let before = -1; before !== shows.size; ) {
    before = shows.size;
    for (const [name, skin] of skins)
      if (asks(skin)) {
        for (let i = problems.length - 1; i >= 0; i--) if (problems[i].skin === name) problems.splice(i, 1);
        written.set(name, writeSkin(name, skin));
      }
  }
  const files = [...written.values()];
  return { files, names, used, problems };
}
export { THEMED, PRESSED };
