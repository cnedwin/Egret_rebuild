// SPDX-License-Identifier: Apache-2.0
import { logicalPath } from '../lib/file-identity.mjs';
import { collectLiteralSkins, loadTypeScript } from './semantic-usage.mjs';

const euiNamespace = 'http://ns.egret.com/eui';
const wingNamespace = 'http://ns.egret.com/wing';
const controls = new Set([
  'Skin',
  'Group',
  'Image',
  'Label',
  'EditableText',
  'TextInput',
  'Rect',
  'Button',
  'ToggleButton',
  'CheckBox',
  'ToggleSwitch',
  'RadioButton',
  'Range',
  'HSlider',
  'VSlider',
  'HScrollBar',
  'VScrollBar',
  'Component',
  'List',
  'DataGroup',
  'TabBar',
  'ProgressBar',
  'BitmapLabel',
  'ItemRenderer',
  'Scroller',
  'ViewStack',
  'Panel'
]);
const layouts = new Set(['BasicLayout', 'HorizontalLayout', 'VerticalLayout', 'TileLayout']);
const containers = new Set([
  'Skin',
  'Group',
  'Component',
  'ItemRenderer',
  'List',
  'TabBar',
  'DataGroup',
  'Scroller',
  'ViewStack',
  'Panel'
]);
const skinHostControls = new Set([
  'Button',
  'ToggleButton',
  'CheckBox',
  'ToggleSwitch',
  'RadioButton',
  'Range',
  'HSlider',
  'VSlider',
  'HScrollBar',
  'VScrollBar',
  'ProgressBar',
  'TextInput',
  'Component',
  'Panel',
  'Scroller',
  'List',
  'TabBar'
]);
const fields = source => new Set(source.split(' '));
const commonNumbers = fields(
  'x y width height minWidth minHeight maxWidth maxHeight left right top bottom horizontalCenter verticalCenter percentWidth percentHeight anchorOffsetX anchorOffsetY scaleX scaleY rotation skewX skewY alpha'
);
const commonBooleans = fields('visible touchEnabled touchChildren includeInLayout');
const commonStrings = fields('id name');
const skinNumbers = fields('width height minWidth minHeight maxWidth maxHeight');
const nonnegativeNumbers = fields(
  'width height minWidth minHeight maxWidth maxHeight percentWidth percentHeight size stroke strokeWeight ellipseWidth ellipseHeight paddingLeft paddingRight paddingTop paddingBottom'
);
const controlNumbers = {
  TabBar: fields('selectedIndex scrollV'),
  ProgressBar: fields('minimum maximum value snapInterval slideDuration'),
  Range: fields('minimum maximum value snapInterval'),
  HSlider: fields('minimum maximum value snapInterval pendingValue'),
  VSlider: fields('minimum maximum value snapInterval pendingValue'),
  HScrollBar: fields('minimum maximum value snapInterval pendingValue'),
  VScrollBar: fields('minimum maximum value snapInterval pendingValue'),
  BitmapLabel: fields('lineSpacing letterSpacing'),
  List: fields('selectedIndex scrollV'),
  DataGroup: fields('scrollV'),
  Group: fields('scrollV scrollH'),
  ViewStack: fields('selectedIndex'),
  EditableText: fields('size stroke maxChars'),
  TextInput: fields('maxChars'),
  Label: fields('size stroke lineSpacing maxChars'),
  Rect: fields('fillAlpha strokeAlpha strokeWeight ellipseWidth ellipseHeight')
};
const controlBooleans = {
  TabBar: fields('requireSelection scrollEnabled useVirtualLayout'),
  List: fields('requireSelection allowMultipleSelection scrollEnabled useVirtualLayout'),
  DataGroup: fields('scrollEnabled useVirtualLayout'),
  EditableText: fields('bold italic multiline displayAsPassword'),
  TextInput: fields('enabled displayAsPassword editable'),
  Label: fields('bold italic multiline wordWrap'),
  Button: fields('enabled'),
  ToggleButton: fields('enabled selected allowDeselection'),
  CheckBox: fields('enabled selected allowDeselection'),
  ToggleSwitch: fields('enabled selected allowDeselection'),
  RadioButton: fields('enabled selected'),
  Range: fields('enabled'),
  HSlider: fields('enabled liveDragging'),
  VSlider: fields('enabled liveDragging'),
  HScrollBar: fields('enabled liveDragging autoVisibility'),
  VScrollBar: fields('enabled liveDragging autoVisibility'),
  Component: fields('enabled'),
  Group: fields('enabled scrollEnabled touchThrough'),
  ViewStack: fields('enabled'),
  Panel: fields('enabled'),
  Rect: fields('enabled'),
  Image: fields('smoothing'),
  BitmapLabel: fields('smoothing')
};
const controlStrings = {
  Scroller: fields('scrollPolicyH scrollPolicyV skinName'),
  TabBar: fields('itemRenderer itemRendererSkinName skinName'),
  ProgressBar: fields('direction skinName'),
  Range: fields('skinName'),
  HSlider: fields('skinName'),
  VSlider: fields('skinName'),
  HScrollBar: fields('skinName'),
  VScrollBar: fields('skinName'),
  BitmapLabel: fields('font text textAlign verticalAlign'),
  List: fields('itemRenderer itemRendererSkinName skinName'),
  DataGroup: fields('itemRenderer itemRendererSkinName skinName'),
  ItemRenderer: fields('skinName'),
  Image: fields('source scaleMode'),
  EditableText: fields('text fontFamily textAlign verticalAlign inputType restrict prompt'),
  TextInput: fields('text prompt restrict inputType skinName'),
  Label: fields('text fontFamily textAlign verticalAlign'),
  Button: fields('label icon skinName'),
  ToggleButton: fields('label icon skinName'),
  CheckBox: fields('label skinName'),
  ToggleSwitch: fields('label skinName'),
  RadioButton: fields('label groupName value skinName'),
  Panel: fields('title skinName'),
  Component: fields('skinName currentState')
};
const controlColors = {
  EditableText: fields('textColor strokeColor promptColor'),
  TextInput: fields('textColor'),
  Label: fields('textColor strokeColor'),
  Rect: fields('fillColor strokeColor')
};
const layoutNumbers = fields('gap paddingLeft paddingRight paddingTop paddingBottom');
const layoutStrings = fields('horizontalAlign verticalAlign');
const alignments = {
  horizontalAlign: fields('left center right justify contentJustify'),
  verticalAlign: fields('top middle bottom justify contentJustify'),
  textAlign: fields('left center right')
};
const tileNumberFields = fields(
  'horizontalGap verticalGap paddingLeft paddingRight paddingTop paddingBottom requestedColumnCount requestedRowCount columnWidth rowHeight'
);
const tileAlignments = {
  horizontalAlign: fields('left center right justify'),
  verticalAlign: fields('top middle bottom justify'),
  orientation: fields('rows'),
  columnAlign: fields('left justifyUsingGap justifyUsingWidth'),
  rowAlign: fields('top justifyUsingGap justifyUsingHeight')
};
const identifier = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/;
const forbiddenIdentifiers = new Set(['constructor', 'prototype', '__proto__']);

function fail(code, message, details) {
  throw Object.assign(new Error(message), { code, details });
}

function lineColumnAt(source, offset) {
  if (typeof source !== 'string' || !Number.isInteger(offset) || offset < 0) return {};
  const clamped = Math.min(offset, source.length);
  let line = 1,
    lineStart = 0;
  for (let i = 0; i < clamped; i++) {
    if (source[i] === '\n') {
      line++;
      lineStart = i + 1;
    }
  }
  return { line, column: clamped - lineStart + 1 };
}

function exmlFailure(path, offset, message, extra = {}, sourceText = undefined) {
  fail('MIGRATE_EXML_UNSUPPORTED', message, { path, offset, ...lineColumnAt(sourceText, offset), ...extra });
}

// Findings of the compile in progress: what converts, but not as the original drew it. They go to the
// caller's report, never into the descriptor tree that the converted project stores. compileExml is
// synchronous and holds the caller's list for exactly its own call. No admitted declaration has one now:
// an Image's `fillMode="repeat"` tiles, whole pictures and sheet frames alike.
let findings;

function themeFailure(path, message, extra = {}) {
  fail('MIGRATE_THEME_UNSUPPORTED', message, { path, ...extra });
}

function isIdentifier(value) {
  return (
    typeof value === 'string' &&
    identifier.test(value) &&
    value.split('.').every(part => !forbiddenIdentifiers.has(part))
  );
}

function charAllowed(code) {
  return (
    code === 0x9 ||
    code === 0xa ||
    code === 0xd ||
    (code >= 0x20 && code <= 0xd7ff) ||
    (code >= 0xe000 && code <= 0xfffd) ||
    (code >= 0x10000 && code <= 0x10ffff)
  );
}

function attributesValue(raw, path, offset, sourceText) {
  const names = { amp: '&', apos: "'", quot: '"', lt: '<', gt: '>' };
  if (raw.includes('<') || [...raw].some(char => !charAllowed(char.codePointAt(0))))
    exmlFailure(path, offset, 'Invalid XML attribute characters.', {}, sourceText);
  return raw.replace(/[\t\r\n]/g, ' ').replace(/&(?:([^&;\s]+);)?/g, (_, entity) => {
    if (Object.hasOwn(names, entity)) return names[entity];
    if (typeof entity === 'string' && /^#(?:[0-9]+|x[0-9a-fA-F]+)$/.test(entity)) {
      const code = entity[1] === 'x' ? Number.parseInt(entity.slice(2), 16) : Number(entity.slice(1));
      if (charAllowed(code)) return String.fromCodePoint(code);
    }
    exmlFailure(path, offset, 'Only predefined or numeric XML entities are admitted.', {}, sourceText);
  });
}

/** Read a bounded XML tree without a DOM, DTD, entity definitions, or executable expressions. */
function readXml(source, path) {
  if (typeof source !== 'string' || Buffer.byteLength(source, 'utf8') > 2 * 1024 * 1024)
    exmlFailure(path, 0, 'EXML must be text no larger than two MiB.');
  const text = source.startsWith('\uFEFF') ? source.slice(1) : source;
  const namePattern = /[A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?/y;
  const spacePattern = /[\t\r\n ]*/y;
  const stack = [];
  let root;
  let cursor = 0;
  let count = 0;

  function readName() {
    namePattern.lastIndex = cursor;
    const match = namePattern.exec(text);
    if (!match) exmlFailure(path, cursor, 'Expected an XML name.', {}, text);
    cursor = namePattern.lastIndex;
    return match[0];
  }

  function skipSpace() {
    spacePattern.lastIndex = cursor;
    spacePattern.exec(text);
    const hadSpace = cursor !== spacePattern.lastIndex;
    cursor = spacePattern.lastIndex;
    return hadSpace;
  }

  const declaration = /^<\?xml\s+version\s*=\s*(?:"1\.0"|'1\.0')(?:\s+encoding\s*=\s*(?:"utf-8"|'utf-8'))?\s*\?>/i.exec(
    text
  );
  if (declaration) cursor = declaration[0].length;
  while (cursor < text.length) {
    skipSpace();
    if (cursor === text.length) break;
    const offset = cursor;
    if (text.startsWith('<!--', cursor)) {
      const close = text.indexOf('-->', cursor + 4);
      if (close < 0 || text.slice(cursor + 4, close).includes('--'))
        exmlFailure(path, offset, 'Invalid XML comment.', {}, text);
      cursor = close + 3;
      continue;
    }
    if (!text.startsWith('<', cursor) || text.startsWith('<!', cursor) || text.startsWith('<?', cursor))
      exmlFailure(path, offset, 'Unexpected text, declaration, or processing instruction.', {}, text);
    cursor++;
    if (text[cursor] === '/') {
      cursor++;
      const name = readName();
      skipSpace();
      if (text[cursor] !== '>' || stack.at(-1)?.name !== name)
        exmlFailure(path, offset, 'Mismatched or malformed XML closing tag.', {}, text);
      stack.pop();
      cursor++;
      continue;
    }

    const name = readName();
    const attributes = new Map();
    let selfClosing = false;
    for (;;) {
      const hadSpace = skipSpace();
      if (text.startsWith('/>', cursor)) {
        selfClosing = true;
        cursor += 2;
        break;
      }
      if (text.startsWith('>', cursor)) {
        cursor++;
        break;
      }
      if (!hadSpace || attributes.size >= 64)
        exmlFailure(path, cursor, 'Invalid or excessive XML attributes.', {}, text);
      const key = readName();
      if (attributes.has(key)) exmlFailure(path, cursor, 'Duplicate XML attribute.', { attribute: key }, text);
      skipSpace();
      if (text[cursor++] !== '=') exmlFailure(path, cursor - 1, 'Expected an XML attribute assignment.', {}, text);
      skipSpace();
      const quote = text[cursor++];
      if (quote !== '"' && quote !== "'") exmlFailure(path, cursor - 1, 'Expected a quoted XML attribute.', {}, text);
      const end = text.indexOf(quote, cursor);
      if (end < 0) exmlFailure(path, cursor, 'Unclosed XML attribute.', {}, text);
      attributes.set(key, attributesValue(text.slice(cursor, end), path, cursor, text));
      cursor = end + 1;
    }
    if (++count > 8192 || stack.length >= 64)
      exmlFailure(path, offset, 'EXML exceeds its structural bounds.', {}, text);
    const namespaces = new Map(stack.at(-1)?.namespaces);
    for (const [key, value] of attributes) {
      if (key === 'xmlns' || key.startsWith('xmlns:')) {
        namespaces.set(key === 'xmlns' ? '' : key.slice(6), value);
        attributes.delete(key);
      }
    }
    const [prefix, local] = name.includes(':') ? name.split(':') : ['', name];
    const namespace = namespaces.get(prefix);
    const customNamespace = namespace === '*' || (namespace?.endsWith('.*') && isIdentifier(namespace.slice(0, -2)));
    const insideWingDeclarations = stack.some(
      ancestor => ancestor.namespace === wingNamespace && ancestor.local === 'Declarations'
    );
    if (
      !insideWingDeclarations &&
      namespace !== euiNamespace &&
      !(namespace === wingNamespace && (local === 'Config' || local === 'Declarations')) &&
      !(customNamespace && isIdentifier(local) && !local.includes('.'))
    )
      exmlFailure(
        path,
        offset,
        'Only declared EUI elements and Wing editor metadata are supported.',
        {
          element: name
        },
        text
      );
    const node = { name, local, namespace, offset, namespaces, attributes, children: [], sourceText: text };
    if (stack.length) stack.at(-1).children.push(node);
    else {
      if (root) exmlFailure(path, offset, 'Expected a single EXML root.', {}, text);
      root = node;
    }
    if (!selfClosing) stack.push(node);
  }
  if (stack.length || !root) exmlFailure(path, cursor, 'Incomplete EXML document.', {}, text);
  return root;
}

function parseColorLiteral(value, path, offset, key, sourceText) {
  if (/^#[0-9a-fA-F]{6}$/.test(value)) return Number.parseInt(value.slice(1), 16);
  if (/^#[0-9a-fA-F]{3}$/.test(value)) {
    const r = value[1],
      g = value[2],
      b = value[3];
    return Number.parseInt(r + r + g + g + b + b, 16);
  }
  if (/^0[xX][0-9a-fA-F]{1,6}$/.test(value)) return Number.parseInt(value.slice(2), 16);
  if (/^\d+$/.test(value)) {
    const num = Number(value);
    if (Number.isSafeInteger(num) && num >= 0 && num <= 0xffffff) return num;
  }
  exmlFailure(path, offset, 'Expected a valid RGB color.', { property: key }, sourceText);
}

function literalNumber(value, path, offset, key, sourceText) {
  if (
    !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) ||
    !Number.isFinite(Number(value)) ||
    Math.abs(Number(value)) > 1_000_000
  )
    exmlFailure(path, offset, 'Expected a finite numeric EXML property.', { property: key }, sourceText);
  return Number(value);
}

// Bindings are a list of literal strings and property paths, interpreted without generating executable code.
function binding(value, path, node, key) {
  if (!value.startsWith('{') || !value.endsWith('}'))
    exmlFailure(path, node.offset, 'Expected one complete binding expression.', { property: key }, node.sourceText);
  const expression = value.slice(1, -1).trim();
  const token = /(?:"((?:[^"\\]|\\["\\])*)"|'((?:[^'\\]|\\['\\])*)'|([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*))/y;
  const parts = [];
  let offset = 0;
  for (;;) {
    token.lastIndex = offset;
    const match = token.exec(expression);
    if (!match || parts.length === 32 || (match[3] && !isIdentifier(match[3])))
      exmlFailure(path, node.offset, 'Unsupported EXML binding expression.', { property: key }, node.sourceText);
    parts.push(match[3] ? { path: match[3].split('.') } : { literal: (match[1] ?? match[2]).replace(/\\(.)/g, '$1') });
    offset = token.lastIndex;
    while (/\s/.test(expression[offset] ?? 'x')) offset++;
    if (offset === expression.length) return { binding: parts };
    if (expression[offset++] !== '+')
      exmlFailure(
        path,
        node.offset,
        'Only string concatenation and property paths are supported.',
        {},
        node.sourceText
      );
    while (/\s/.test(expression[offset] ?? 'x')) offset++;
  }
}

function stateNames(value, path, node) {
  const list = value.split(',').map(name => name.trim());
  if (
    list.length > 64 ||
    new Set(list).size !== list.length ||
    list.some(name => !isIdentifier(name) || name.includes('.'))
  )
    exmlFailure(path, node.offset, 'Invalid or duplicate EXML state name.', {}, node.sourceText);
  return list;
}

function readProperties(node, path, ids, layout = false) {
  const properties = new Map();
  const src = node.sourceText;
  for (const [key, value] of node.attributes) {
    const type = node.local;
    if (key === 'class' && type === 'Skin') continue;
    if (type === 'ProgressBar' && key === 'direction' && !['ltr', 'rtl', 'ttb', 'btt'].includes(value))
      exmlFailure(path, node.offset, 'Unsupported progress direction.', {}, src);
    if (!layout && type !== 'Skin' && key === 'locked' && ['true', 'false'].includes(value)) continue;
    if (type === 'Image' && key === 'fillMode' && ['scale', 'clip', 'repeat'].includes(value)) {
      // The bridge tiles repeat with the picture's untrimmed size, as Egret does.
      properties.set(key, value);
      continue;
    }
    if (type === 'Image' && key === 'pixelHitTest' && value === 'false') continue;
    if (
      (type === 'Image' || (!layout && node.namespace !== euiNamespace && !value.includes('{'))) &&
      key === 'scale9Grid'
    ) {
      const values = value.split(',').map(part => literalNumber(part.trim(), path, node.offset, key, src));
      if (values.length !== 4 || values.some(n => n < 0) || !values[2] || !values[3])
        exmlFailure(path, node.offset, 'Expected a nonnegative nine-slice rectangle with a positive center.', {}, src);
      const [x, y, width, height] = values;
      properties.set(key, { x, y, width, height });
      continue;
    }
    if (layout && type === 'TileLayout') {
      if (tileNumberFields.has(key)) {
        const number = literalNumber(value, path, node.offset, key, src);
        if (number < 0 || ((key === 'columnWidth' || key === 'rowHeight') && number <= 0))
          exmlFailure(
            path,
            node.offset,
            'Tile spacing and cell dimensions must be nonnegative.',
            { property: key },
            src
          );
        if ((key === 'requestedColumnCount' || key === 'requestedRowCount') && !Number.isInteger(number))
          exmlFailure(path, node.offset, 'Tile requested counts must be integers.', { property: key }, src);
        properties.set(key, number);
        continue;
      }
      if (Object.hasOwn(tileAlignments, key)) {
        if (!tileAlignments[key].has(value))
          exmlFailure(path, node.offset, 'Unsupported row-major tile layout property.', { property: key, value }, src);
        properties.set(key, value);
        continue;
      }
      exmlFailure(path, node.offset, 'Unsupported row-major tile layout property.', { property: key }, src);
    }
    if (type === 'Skin' && !skinNumbers.has(key))
      exmlFailure(path, node.offset, 'Skin root properties must describe its dimensions.', { property: key }, src);
    if (layout && type === 'BasicLayout')
      exmlFailure(path, node.offset, 'BasicLayout needs no linear layout properties.', { property: key }, src);
    const custom = node.namespace !== euiNamespace && !layout;
    const customProperty = custom && isIdentifier(key) && !key.includes('.') && !/^on/i.test(key);
    if (value.includes('{') || value.includes('}')) {
      if (
        layout ||
        ['Skin'].includes(type) ||
        ['id', 'skinName', 'itemRenderer', 'itemRendererSkinName'].includes(key) ||
        !(
          customProperty ||
          commonNumbers.has(key) ||
          commonBooleans.has(key) ||
          key === 'name' ||
          controlNumbers[type]?.has(key) ||
          controlBooleans[type]?.has(key) ||
          controlStrings[type]?.has(key) ||
          controlColors[type]?.has(key) ||
          (['List', 'TabBar', 'DataGroup'].includes(type) && key === 'dataProvider')
        )
      )
        exmlFailure(path, node.offset, 'Binding target has no migration rule.', { property: key }, src);
      properties.set(key, binding(value, path, node, key));
      continue;
    }
    if (!layout && key === 'id') {
      if (!isIdentifier(value) || value.includes('.') || ids.has(value))
        exmlFailure(path, node.offset, 'Expected a unique safe skin part ID.', { id: value }, src);
      ids.add(value);
    }
    if (layout ? layoutNumbers.has(key) : commonNumbers.has(key) || controlNumbers[type]?.has(key)) {
      if ((key === 'width' || key === 'height') && value.endsWith('%')) {
        const percent = literalNumber(value.slice(0, -1), path, node.offset, key, src);
        if (percent < 0) exmlFailure(path, node.offset, 'Expected a nonnegative percentage.', { property: key }, src);
        properties.set(key, percent + '%');
      } else {
        const number = literalNumber(value, path, node.offset, key, src);
        if (nonnegativeNumbers.has(key) && number < 0)
          exmlFailure(path, node.offset, 'Expected a nonnegative layout or style value.', { property: key }, src);
        if (['alpha', 'fillAlpha', 'strokeAlpha'].includes(key) && (number < 0 || number > 1))
          exmlFailure(path, node.offset, 'Expected alpha between zero and one.', { property: key }, src);
        if (key === 'stroke' && number > 512)
          exmlFailure(path, node.offset, 'Outline radius exceeds 512.', { property: key }, src);
        properties.set(key, number);
      }
    } else if (!layout && (commonBooleans.has(key) || controlBooleans[type]?.has(key))) {
      if (value !== 'true' && value !== 'false')
        exmlFailure(path, node.offset, 'Expected a literal boolean.', { property: key }, src);
      properties.set(key, value === 'true');
    } else if (!layout && controlColors[type]?.has(key)) {
      properties.set(key, parseColorLiteral(value, path, node.offset, key, src));
    } else if (
      layout ? layoutStrings.has(key) : commonStrings.has(key) || controlStrings[type]?.has(key) || customProperty
    ) {
      if ((key === 'scrollPolicyH' || key === 'scrollPolicyV') && !['auto', 'off', 'on'].includes(value))
        exmlFailure(path, node.offset, 'Unsupported scroll policy.', { property: key, value }, src);
      if (key === 'itemRenderer' && !isIdentifier(value))
        exmlFailure(path, node.offset, 'Invalid item renderer class.', {}, src);
      if (Object.hasOwn(alignments, key) && !alignments[key].has(value))
        exmlFailure(path, node.offset, 'Unsupported layout or label alignment.', { property: key, value }, src);
      properties.set(key, value);
    } else
      exmlFailure(path, node.offset, 'EXML property requires a migration rule.', { element: type, property: key }, src);
  }
  for (const axis of ['Width', 'Height']) {
    const minimum = properties.get('min' + axis),
      maximum = properties.get('max' + axis);
    if (minimum !== undefined && maximum !== undefined && minimum > maximum)
      exmlFailure(path, node.offset, 'Minimum EUI dimension exceeds its maximum.', { axis }, src);
  }
  return Object.fromEntries(properties);
}

// EUI's Object attributes have type "any" and are compiled as strings, even for
// numeric-looking values. Admit literal rows only, without interpreting expressions.
function inlineRows(declaration, path) {
  function childrenOf(node, type) {
    if (node.namespace !== euiNamespace || node.local !== type || node.attributes.size || node.children.length !== 1)
      exmlFailure(path, node.offset, 'Expected one static list provider with a single array.', {}, node.sourceText);
    return node.children[0];
  }
  const collection = declaration.local === 'dataProvider' ? childrenOf(declaration, 'dataProvider') : declaration;
  const array = childrenOf(collection, 'ArrayCollection');
  if (array.namespace !== euiNamespace || array.local !== 'Array' || array.attributes.size)
    exmlFailure(path, array.offset, 'Expected one inline Array of Object records.', {}, array.sourceText);
  return array.children.map(row => {
    if (row.namespace !== euiNamespace || row.local !== 'Object' || row.children.length)
      exmlFailure(path, row.offset, 'Expected a literal Object record.', {}, row.sourceText);
    for (const [key, value] of row.attributes) {
      if (!isIdentifier(key) || key.includes('.') || key === 'id' || /[{}]/.test(value))
        exmlFailure(path, row.offset, 'Unsupported inline list field.', { property: key }, row.sourceText);
    }
    return Object.fromEntries(row.attributes);
  });
}

// Lower only local display-part tracks. No generated code, object paths or arbitrary setters.
function compileTweenGroup(group, path) {
  const allowed = fields('x y scaleX scaleY rotation skewX skewY alpha');
  const requireShape = (node, valid) => {
    if (!valid)
      exmlFailure(
        path,
        node.offset,
        'Expected a static TweenGroup targeting local skin parts.',
        { element: node.local },
        node.sourceText
      );
  };
  const id = group.attributes.get('id');
  requireShape(group, id && group.attributes.size === 1 && group.children.length);
  const tracks = group.children.map(item => {
    const target = /^\{([$\w]+)\}$/.exec(item.attributes.get('target'))?.[1];
    requireShape(
      item,
      item.namespace === group.namespace &&
        item.local === 'TweenItem' &&
        item.attributes.size === 1 &&
        isIdentifier(target) &&
        item.children.length
    );
    const steps = item.children.map(step => {
      const kind = step.local;
      const attributes = step.attributes;
      requireShape(
        step,
        step.namespace === group.namespace && ['Wait', 'To', 'Set'].includes(kind) && step.children.length <= 1
      );
      const duration = literalNumber(attributes.get('duration') ?? '0', path, step.offset, 'duration', step.sourceText);
      const ease = attributes.get('ease') ?? 'linear';
      requireShape(
        step,
        duration >= 0 &&
          /^(?:none|linear|(?:quad|cubic|quart|quint|sine|circ|expo|bounce|back|elastic)(?:In|Out|InOut))$/.test(ease)
      );
      for (const key of attributes.keys())
        requireShape(step, (kind !== 'Set' && key === 'duration') || (kind === 'To' && key === 'ease'));
      const values = {};
      for (const props of step.children) {
        const obj = props.children[0];
        requireShape(
          props,
          kind !== 'Wait' &&
            props.namespace === group.namespace &&
            props.local === 'props' &&
            !props.attributes.size &&
            props.children.length === 1 &&
            obj.namespace === euiNamespace &&
            obj.local === 'Object' &&
            !obj.children.length
        );
        for (const [key, value] of obj.attributes) {
          requireShape(obj, allowed.has(key));
          values[key] = literalNumber(value.replace(/^\{([^{}]+)\}$/, '$1'), path, obj.offset, key, obj.sourceText);
        }
      }
      return { kind, duration, ease, values };
    });
    return { target, steps };
  });
  return { id, tracks };
}

function compileNode(node, path, ids, knownStates = []) {
  const custom = node.namespace !== euiNamespace;
  const src = node.sourceText;
  const metadata = {};
  const simple = new Map();
  const special = new Map();
  if (node.local === 'Skin') {
    knownStates = node.attributes.has('states') ? stateNames(node.attributes.get('states'), path, node) : [];
    if (knownStates.length) metadata.states = knownStates;
  }
  for (const [key, value] of node.attributes) {
    if (key === 'states' && node.local === 'Skin') continue;
    if (key === 'currentState' && node.local === 'Skin') {
      if (!isIdentifier(value) || value.includes('.') || (knownStates.length && !knownStates.includes(value)))
        exmlFailure(path, node.offset, 'Unknown initial skin state.', { state: value }, src);
      metadata.initialState = value;
      continue;
    }
    if (key === 'includeIn' || key === 'excludeFrom') {
      const names = stateNames(value, path, node);
      if (
        node.local === 'Skin' ||
        names.some(name => !knownStates.includes(name)) ||
        metadata.includeIn ||
        metadata.excludeFrom
      )
        exmlFailure(path, node.offset, 'Unknown or conflicting conditional state.', { property: key }, src);
      metadata[key] = names;
    } else if (key.includes('.')) {
      const [property, name, extra] = key.split('.');
      if (
        node.local === 'Skin' ||
        extra !== undefined ||
        !knownStates.includes(name) ||
        !isIdentifier(property) ||
        ['id', 'skinName', 'itemRenderer', 'itemRendererSkinName'].includes(property)
      )
        exmlFailure(path, node.offset, 'Unsupported state override.', { property: key }, src);
      if (!special.has(name)) special.set(name, new Map());
      special.get(name).set(property, value);
    } else simple.set(key, value);
  }
  if (special.size)
    metadata.overrides = Object.fromEntries(
      [...special].map(([name, attributes]) => [name, readProperties({ ...node, attributes }, path, ids)])
    );
  if (!custom && !controls.has(node.local))
    exmlFailure(path, node.offset, 'EXML control requires a migration rule.', { element: node.local }, src);
  const properties = readProperties({ ...node, attributes: simple }, path, ids);
  const children = [];
  let layout;
  for (const child of node.children) {
    // Wing stores preview dimensions and non-visual declarations alongside the editor ID.
    if (child.namespace === wingNamespace) {
      if (child.local === 'Declarations') {
        if (node.local !== 'Skin' || child.attributes.size)
          exmlFailure(path, child.offset, 'Unsupported Wing Declarations block.', {}, src);
        const checkDeclIds = items => {
          for (const item of items) {
            if (item.attributes.has('id')) {
              const declId = item.attributes.get('id');
              if (!isIdentifier(declId) || declId.includes('.') || ids.has(declId))
                exmlFailure(path, item.offset, 'Expected a unique safe declaration ID.', { id: declId }, src);
              ids.add(declId);
            }
            if (item.children.length) checkDeclIds(item.children);
          }
        };
        checkDeclIds(child.children);
        for (const decl of child.children)
          if (decl.namespace === 'egret.tween.*' && decl.local === 'TweenGroup')
            (metadata.tweenGroups ??= []).push(compileTweenGroup(decl, path));
        continue;
      }
      if (
        node.local !== 'Skin' ||
        child.children.length ||
        [...child.attributes.keys()].some(key => !['id', 'scale9Grid', 'width', 'height'].includes(key)) ||
        !/^[A-Za-z0-9_-]{1,128}$/.test(child.attributes.get('id') ?? '')
      )
        exmlFailure(path, child.offset, 'Unsupported Wing metadata.', {}, src);
      continue;
    }
    if (
      // Egret 5 resolves a property by its parent's type and the child's
      // local name. An editor may have preserved an older component prefix.
      (child.namespace === euiNamespace || custom) &&
      child.local === 'skinName' &&
      (skinHostControls.has(node.local) || custom)
    ) {
      if (
        metadata.inlineSkin ||
        properties.skinName ||
        child.attributes.size ||
        child.children.length !== 1 ||
        child.children[0].namespace !== euiNamespace ||
        child.children[0].local !== 'Skin'
      )
        exmlFailure(path, child.offset, 'Expected one inline component skin.', {}, src);
      // Each component owns its named skin parts independently of its enclosing scene.
      metadata.inlineSkin = compileNode(child.children[0], path, new Set());
      continue;
    }
    if (!containers.has(node.local) && !custom)
      exmlFailure(path, child.offset, 'The control does not admit declarative children.', { element: node.local }, src);
    if (node.local === 'Scroller' && !custom) {
      const wrapped = child.namespace === euiNamespace && child.local === 'viewport';
      const viewport = wrapped ? child.children[0] : child;
      if (
        children.length ||
        (wrapped && (child.attributes.size || child.children.length !== 1)) ||
        viewport?.namespace !== euiNamespace ||
        !['List', 'TabBar', 'DataGroup', 'Group'].includes(viewport.local)
      )
        exmlFailure(path, child.offset, 'A Scroller requires exactly one Group, List or DataGroup viewport.', {}, src);
      children.push(compileNode(viewport, path, ids, knownStates));
    } else if (
      child.namespace === euiNamespace &&
      child.local === 'itemRendererSkinName' &&
      ['List', 'TabBar', 'DataGroup'].includes(node.local)
    ) {
      if (
        metadata.itemRendererSkin ||
        properties.itemRendererSkinName ||
        child.attributes.size ||
        child.children.length !== 1 ||
        child.children[0].namespace !== euiNamespace ||
        child.children[0].local !== 'Skin'
      )
        exmlFailure(path, child.offset, 'Expected a single inline renderer skin.', {}, src);
      metadata.itemRendererSkin = compileNode(child.children[0], path, new Set());
    } else if (
      child.namespace === euiNamespace &&
      ['ArrayCollection', 'dataProvider'].includes(child.local) &&
      ['List', 'DataGroup', 'TabBar'].includes(node.local)
    ) {
      if (
        metadata.inlineRows ||
        properties.dataProvider ||
        [...special.values()].some(fields => fields.has('dataProvider'))
      )
        exmlFailure(path, child.offset, 'A list may declare only one data provider.', {}, src);
      metadata.inlineRows = inlineRows(child, path);
    } else if (child.namespace === euiNamespace && child.local === 'layout') {
      const definition = child.children[0];
      if (
        layout !== undefined ||
        child.attributes.size ||
        child.children.length !== 1 ||
        definition?.namespace !== euiNamespace ||
        !layouts.has(definition?.local) ||
        definition.children.length
      )
        exmlFailure(path, child.offset, 'Expected one supported layout declaration.', {}, src);
      layout = { type: definition.local, properties: readProperties(definition, path, ids, true) };
    } else {
      if (child.local === 'Skin') exmlFailure(path, child.offset, 'Only the root may declare a Skin.', {}, src);
      if (['List', 'TabBar', 'DataGroup'].includes(node.local))
        exmlFailure(path, child.offset, 'List children require an item renderer skin.', {}, src);
      children.push(compileNode(child, path, ids, knownStates));
    }
  }
  if (metadata.tweenGroups) {
    const targets = new Set();
    const collect = parts => {
      for (const part of parts) {
        if (part.properties.id) targets.add(part.properties.id);
        collect(part.children);
      }
    };
    collect(children);
    for (const group of metadata.tweenGroups)
      for (const track of group.tracks)
        if (!targets.has(track.target))
          exmlFailure(path, node.offset, 'Tween target must name a local skin part.', { target: track.target }, src);
  }
  return {
    type: custom ? 'Custom' : node.local,
    ...(custom ? { className: node.namespace === '*' ? node.local : node.namespace.slice(0, -1) + node.local } : {}),
    properties,
    children,
    ...metadata,
    ...(layout === undefined ? {} : { layout })
  };
}

/**
 * Compile the admitted static EUI skin grammar to data for the migration bridge. Give `findings` an
 * array to receive, in source order, what converts but is not drawn as the original drew it.
 */
export function compileExml(text, { path = '<EXML>', findings: sink } = {}) {
  const outer = findings;
  const own = (findings = []);
  try {
    const node = readXml(text, path);
    if (node.local !== 'Skin' || node.namespace !== euiNamespace)
      exmlFailure(path, node.offset, 'Expected a Skin root.', {}, node.sourceText);
    const className = node.attributes.get('class') ?? null;
    if (className !== null && !isIdentifier(className))
      exmlFailure(path, node.offset, 'Invalid skin class name.', {}, node.sourceText);
    const skin = { className, root: compileNode(node, path, new Set()), sourcePath: path };
    // Only a skin that compiled completely reports.
    sink?.push(...own.sort((a, b) => a.offset - b.offset));
    return skin;
  } finally {
    findings = outer;
  }
}

function portableExml(value, themePath) {
  if (typeof value !== 'string' || !value.endsWith('.exml'))
    themeFailure(themePath, 'Expected a local EXML path.', { entry: value });
  try {
    return logicalPath(value);
  } catch {
    themeFailure(themePath, 'Expected a portable EXML path.', { entry: value });
  }
}

const themeFields = new Set(['skins', 'exmls', 'styles', 'autoGenerateExmlsList', 'path']);
const record = value => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Discover theme-owned EXML files through the caller's admitted read function. No directory or network
 * scan occurs. `findings` receives the findings of every skin, in theme order.
 */
export function discoverLegacySkins(
  read,
  themePath = 'resource/default.thm.json',
  { maxSkins = 512, findings: sink, scripts = [], typescript } = {}
) {
  let declaration;
  const bytes = read(themePath).bytes;
  try {
    declaration = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    themeFailure(themePath, 'Expected a UTF-8 JSON theme declaration.');
  }
  if (
    !record(declaration) ||
    Object.keys(declaration).some(key => !themeFields.has(key)) ||
    (declaration.path !== undefined && declaration.path !== themePath) ||
    (declaration.skins !== undefined && !record(declaration.skins)) ||
    (declaration.exmls !== undefined && !Array.isArray(declaration.exmls)) ||
    (declaration.autoGenerateExmlsList !== undefined && typeof declaration.autoGenerateExmlsList !== 'boolean') ||
    (declaration.styles !== undefined && (!record(declaration.styles) || Object.keys(declaration.styles).length))
  )
    themeFailure(themePath, 'Theme declaration requires a migration rule.');

  const keyByFold = new Map();
  const sources = [];
  const remember = value => {
    const key = portableExml(value, themePath);
    const previous = keyByFold.get(key.toLowerCase());
    if (previous !== undefined && previous !== key)
      themeFailure(themePath, 'Case-ambiguous theme paths.', { entries: [previous, key] });
    if (previous === undefined) {
      keyByFold.set(key.toLowerCase(), key);
      sources.push(key);
    }
  };
  for (const key of declaration.exmls ?? []) remember(key);
  const skins = Object.entries(declaration.skins ?? {});
  for (const [key, value] of skins) {
    if (!isIdentifier(key) || typeof value !== 'string')
      themeFailure(themePath, 'Invalid default skin mapping.', { key });
    if (value.endsWith('.exml')) remember(value);
    else if (!isIdentifier(value)) themeFailure(themePath, 'Expected a local skin class or EXML path.', { key });
  }

  if (sources.length > maxSkins) themeFailure(themePath, 'Theme exceeds the supported number of EXML files.');
  const classes = new Map();
  const exmls = sources.map(path => {
    const bytes = read(path).bytes;
    let text;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      themeFailure(themePath, 'EXML is not valid UTF-8.', { path });
    }
    const compiled = compileExml(text, { path, findings: sink });
    if (compiled.className !== null) {
      if (classes.has(compiled.className))
        themeFailure(themePath, 'Duplicate EXML class.', {
          className: compiled.className,
          files: [classes.get(compiled.className), path]
        });
      classes.set(compiled.className, path);
    }
    return compiled;
  });
  for (const [key, value] of skins) {
    if (!value.endsWith('.exml') && !classes.has(value))
      themeFailure(themePath, 'Default skin class is not declared in the admitted EXML.', { key, value });
  }
  if (typescript !== undefined && scripts.length) {
    const files = scripts.map(({ path }) => ({ path, text: read(path).bytes.toString('utf8') }));
    const literals = collectLiteralSkins(loadTypeScript(typescript), files, skinHostControls);
    if (exmls.length + literals.length > maxSkins)
      themeFailure(themePath, 'Theme exceeds the supported number of EXML skins.');
    for (const { file, literal, offset, line, column } of literals) {
      let compiled;
      try {
        compiled = compileExml(literal, { path: file, findings: sink });
      } catch (error) {
        if (error.code !== 'MIGRATE_EXML_UNSUPPORTED') throw error;
        // Escapes in TypeScript may shift XML offsets. Keep the two coordinates distinct.
        error.details = {
          ...error.details,
          xmlLine: error.details.line,
          xmlColumn: error.details.column,
          offset,
          line,
          column
        };
        throw error;
      }
      if (compiled.className !== null)
        exmlFailure(file, offset, 'Expected an anonymous EXML skin literal.', { line, column });
      exmls.push({ ...compiled, literal });
    }
  }
  const customComponents = new Set();
  function collect(node) {
    if (node.type === 'Custom') customComponents.add(node.className);
    if (node.properties.itemRenderer && node.properties.itemRenderer !== 'eui.ItemRenderer')
      customComponents.add(node.properties.itemRenderer);
    if (node.inlineSkin) collect(node.inlineSkin);
    if (node.itemRendererSkin) collect(node.itemRendererSkin);
    node.children.forEach(collect);
  }
  for (const skin of exmls) collect(skin.root);
  return {
    themePath,
    skins: Object.fromEntries(skins),
    exmls,
    ...(customComponents.size ? { customComponents: [...customComponents].sort() } : {})
  };
}
