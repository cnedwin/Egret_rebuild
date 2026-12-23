// SPDX-License-Identifier: Apache-2.0
/**
 * Begins the controls of a game's own: for each class that a skin names, a function that makes what the class goes back
 * to and wears its skin. What the class does is written by hand after that, in the same file.
 */
import path from 'node:path';

const upper = word => word[0].toUpperCase() + word.slice(1),
  plain = name => name.replace(/^.*\./, '');

/** What a class of EUI is made with, the name of what comes back, and the type of its options. */
const MADE = {
  Label: ['label', 'label', 'SkinLabelOptions'],
  EditableText: ['field', 'field', 'SkinFieldOptions'],
  BitmapLabel: ['digits', 'digits', 'SkinDigitsOptions'],
  Image: ['picture', 'picture', 'SkinPictureOptions'],
  Rect: ['shape', 'shape', 'SkinShapeOptions'],
  Button: ['button', 'button', 'SkinButtonOptions'],
  ToggleButton: ['toggle', 'toggle', 'SkinToggleOptions'],
  CheckBox: ['toggle', 'toggle', 'SkinToggleOptions'],
  ToggleSwitch: ['toggle', 'toggle', 'SkinToggleOptions'],
  RadioButton: ['radio', 'radio', 'SkinRadioOptions'],
  ProgressBar: ['bar', 'bar', 'SkinBarOptions'],
  HSlider: ['slider', 'slider', 'SkinSliderOptions'],
  VSlider: ['slider', 'slider', 'SkinSliderOptions'],
  TextInput: ['input', 'input', 'SkinInputOptions'],
  Scroller: ['scroll', 'scroll', 'SkinScrollOptions'],
  List: ['list', 'list', 'SkinListOptions'],
  DataGroup: ['list', 'list', 'SkinListOptions'],
  TabBar: ['tabs', 'tabs', 'SkinTabsOptions'],
  ViewStack: ['pages', 'pages', 'SkinPagesOptions']
};

/**
 * Where the new version of every class with a look of its own stands: in the place that the old one had. `place(file)`
 * tells where that is now.
 */
export function controlsOf(units, place = file => file.replace(/\.ts$/, '')) {
  const controls = new Map(),
    inFile = Map.groupBy(
      units.filter(one => one.class),
      one => one.file
    );
  for (const unit of units) {
    if (!unit.class || unit.kind === 'code' || unit.kind === 'entry') continue;
    const name = plain(unit.class),
      base = unit.extends.find(one => /^eui\./.test(one))?.slice(4),
      file = place(
        inFile.get(unit.file).length > 1 ? path.posix.join(path.posix.dirname(unit.file), upper(name)) : unit.file
      );
    controls.set(unit.class, { name: 'create' + upper(name), file, base: MADE[base] ? base : undefined, unit });
  }
  return controls;
}

const typeOf = value =>
  typeof value === 'number' || typeof value === 'boolean' || typeof value === 'string' ? typeof value : 'unknown';

/**
 * `asked` is what skins set of the control, by name, and `skin` the function that dresses it, as `{ name, file }`, unless
 * a skin that holds the control gives it another one: `skinned` says whether any does. `usual` begins the options of
 * words, and `about` is what the original says of the class.
 */
export function controlText({
  control,
  asked = new Map(),
  changed = new Set(),
  skin,
  skinned = false,
  usual = '',
  about,
  original
}) {
  const name = control.name.replace(/^create/, ''),
    [call, word, type] = MADE[control.base] ?? ['box', 'root', 'SkinBoxOptions'],
    generic = /^Skin(?:List|Tabs)Options$/.test(type) ? `${type}<any>` : type,
    known = OPTIONS[call] ?? [],
    own = [...asked].filter(([key]) => !PLACE.has(key) && !known.includes(key)),
    // A view of its own that is given another skin has the parts of that one.
    given = call === 'box' && skinned;
  const wears = skin && !['label', 'digits', 'picture', 'shape', 'field', 'pages'].includes(call),
    options = `${name}Options`,
    names = own.map(([key]) => key),
    taken = [...(given ? [wears ? `skin = ${skin.name}` : 'skin'] : []), ...names];
  const later = [...changed],
    changes = later.length
      ? [
          '  /** Takes what its skin changes of it afterwards. */',
          `  function set({ ${later.join(', ')} }: Partial<Pick<${options}, ${later.map(one => `'${one}'`).join(' | ')}>>): void {`,
          ...later.map(one => `    void ${one};`),
          '  }'
        ]
      : [];
  const first = (wears ? `skin: ${skin.name}, ` : '') + (call === 'label' || call === 'field' ? usual : '');
  const dressed = !given ? skin?.name : wears ? `skin as typeof ${skin.name}` : 'skin';
  let from = skin && path.posix.relative(path.posix.dirname(control.file), skin.file);
  if (from && !from.startsWith('.')) from = './' + from;
  const lines = [
    `import type { ${[type, 'SkinUi', ...(given ? ['SkinBox'] : [])].sort().join(', ')} } from '@egret/2d';`,
    ...(wears ? [`import { ${skin.name} } from '${from}.ts';`] : []),
    '',
    own.length || given ? `export interface ${options} extends ${generic} {` : `export type ${options} = ${generic};`,
    ...(given
      ? [
          `  /** What it wears${wears ? `: ${skin.name} unless given` : ''}. */`,
          `  readonly skin${wears ? '?' : ''}: (ui: SkinUi, root: SkinBox) => object;`
        ]
      : []),
    ...own.map(([key, value]) => `  readonly ${/^[\w$]+$/.test(key) ? key : `'${key}'`}?: ${typeOf(value)};`),
    ...(own.length || given ? ['}'] : []),
    '',
    ...(about ? about.split('\n') : [`/** ${name} of the original, ${original}. */`]),
    `export function ${control.name}(ui: SkinUi, ${taken.length ? `{ ${taken.join(', ')}, ...options }` : 'options'}: ${options}) {`,
    ...(call === 'box'
      ? wears || given
        ? [
            ...(changes.length
              ? [`  const made = ui.view(${dressed}, options);`, ...changes, '  return { ...made, set };']
              : [`  return ui.view(${dressed}, options);`])
          ]
        : ['  const root = ui.box(options);', ...changes, `  return { root${changes.length ? ', set' : ''} };`]
      : [
          `  const ${word} = ui.${call}(${first ? `{ ${first}...options }` : 'options'});`,
          ...changes,
          `  return { root: ${word}, ${word}${changes.length ? ', set' : ''} };`
        ]),
    '}',
    ''
  ];
  return lines.join('\n');
}
const PLACE = new Set(
  'in x y left right top bottom centerX centerY width height minWidth minHeight maxWidth maxHeight scale anchor rotation skew alpha visible collapse loose name skin'.split(
    ' '
  )
);
const WORDS =
    'text size color bold italic stroke strokeColor align verticalAlign lineSpacing wordWrap fontFamily'.split(' '),
  PRESSED = ['text', 'icon', 'enabled'];
const OPTIONS = {
  label: WORDS,
  field: [...WORDS, 'prompt', 'promptColor', 'maxLength', 'restrict', 'password', 'lines'],
  digits: ['font', 'text', 'letterSpacing', 'lineSpacing', 'align', 'verticalAlign'],
  picture: ['picture', 'slice', 'fill', 'blend'],
  shape: ['color', 'opacity', 'stroke', 'strokeColor', 'strokeAlpha', 'radius'],
  button: PRESSED,
  toggle: [...PRESSED, 'on'],
  radio: [...PRESSED, 'on', 'group', 'value'],
  bar: ['min', 'max', 'value', 'step', 'seconds', 'from'],
  slider: ['min', 'max', 'value', 'step', 'vertical', 'enabled'],
  input: ['text', 'prompt', 'maxLength', 'restrict', 'enabled', 'password', 'color']
};
