// SPDX-License-Identifier: Apache-2.0
/**
 * Reads EXML skins into plain trees: what stands where, in which state it changes, what it is bound to and how it moves.
 * Nothing is refused for being unknown. A node or a property that no rule covers stays in the tree under its own name.
 */

const names = { amp: '&', apos: "'", quot: '"', lt: '<', gt: '>' };
const decode = text =>
  text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, name) =>
    name[0] === '#'
      ? String.fromCodePoint(name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1)))
      : (names[name] ?? whole)
  );

/** A small XML reader. Text between elements has no meaning in EXML and is left out. */
export function readXml(source) {
  const text = source.replace(/^\uFEFF/, ''),
    token =
      /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<!(?:[^>"']|"[^"]*"|'[^']*')*>|<\/\s*([^\s>]+)\s*>|<([^\s/>]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
  const stack = [];
  let root,
    line = 1,
    last = 0;
  for (const match of text.matchAll(token)) {
    line += text.slice(last, match.index).split('\n').length - 1;
    last = match.index;
    const [, closing, opening, inside, alone] = match;
    if (closing) {
      if (stack.at(-1)?.name !== closing) throw new Error(`Line ${line}: </${closing}> closes nothing that is open.`);
      stack.pop();
    } else if (opening) {
      const node = { name: opening, line, attributes: {}, children: [] };
      for (const [, name, double, single] of inside.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))
        node.attributes[name] = decode(double ?? single);
      if (stack.length) stack.at(-1).children.push(node);
      else if (root) throw new Error(`Line ${line}: a second root element.`);
      else root = node;
      if (!alone) stack.push(node);
    }
  }
  if (!root) throw new Error('The file holds no element.');
  if (stack.length) throw new Error(`Line ${stack.at(-1).line}: <${stack.at(-1).name}> is never closed.`);
  return root;
}

const list = value =>
  String(value)
    .split(',')
    .map(one => one.trim())
    .filter(Boolean);
const COLOR = /color$/i;

/** The value of an attribute as EXML understands it. A share such as `50%` stays text. */
function valueOf(name, raw) {
  const text = raw.trim();
  if (name === 'text' || name === 'label' || name === 'prompt') return raw.replace(/\\n/g, '\n');
  if (
    /^(?:source|icon|skinName|name|class|font|fontFamily|itemRenderer\w*|restrict|currentState|groupName|mask|title)$/.test(
      name
    )
  )
    return text;
  if (COLOR.test(name) && /^(?:0x|#)?[\da-f]{1,8}$/i.test(text))
    return /^(?:0x|#)/i.test(text) ? parseInt(text.replace(/^(?:0x|#)/i, ''), 16) : Number(text);
  if (/^(?:0x|#)[\da-f]+$/i.test(text)) return parseInt(text.replace(/^(?:0x|#)/i, ''), 16);
  if (text !== '' && Number.isFinite(Number(text))) return Number(text);
  if (text === 'true' || text === 'false') return text === 'true';
  if (name === 'scale9Grid') return list(text).map(Number);
  return text;
}

/** What stands in `{data.name}`. Braces bind a value where they are around all of it; `{0} left` is words. */
export function bindingOf(raw) {
  const text = raw.trim();
  return /^\{(?!\{)[\s\S]*\}$/.test(text) ? text.slice(1, -1).trim() : undefined;
}
/** `{12}` is the number itself. */
const still = raw => raw.replace(/^\s*\{\s*(-?[\d.]+|true|false)\s*\}\s*$/, '$1');

/** An object as a tween writes it: `{{x:10,alpha:0.5}}`. */
const looseObject = raw =>
  Object.fromEntries(
    [...raw.matchAll(/["']?([\w$]+)["']?\s*:\s*("[^"]*"|'[^']*'|[^,{}]+)/g)].map(([, name, value]) => [
      name,
      valueOf(name, value.trim().replace(/^["']|["']$/g, ''))
    ])
  );

/** `file` names the skin in messages and in the result. */
export function readSkin(text, file) {
  const root = readXml(text);
  const spaces = {};
  (function collect(node) {
    for (const [name, value] of Object.entries(node.attributes))
      if (/^xmlns(?::|$)/.test(name)) spaces[name.slice(6)] ??= value;
    node.children.forEach(collect);
  })(root);
  const parts = [],
    motions = [],
    sources = new Set(),
    words = new Set(),
    inline = [];
  const split = name => (name.includes(':') ? name.split(':') : ['', name]);
  const isEditor = prefix => /\/wing$/.test(spaces[prefix] ?? '');
  const isEui = prefix => /ns\.egret\.com\/eui$/.test(spaces[prefix] ?? '');

  function readNode(node) {
    const [prefix, local] = split(node.name),
      space = spaces[prefix] ?? '';
    const made = { kind: local, line: node.line, props: {}, children: [] };
    // Everything outside of EUI's own namespace is a class of the game or of a library.
    if (!isEui(prefix)) made.custom = space && space !== '*' ? space.replace(/\*$/, '') + local : local;
    const put = (name, given) => {
      const [property, state] = name.split('.'),
        raw = still(given),
        bound = bindingOf(raw);
      if (bound) (made.binds ??= {})[name] = bound;
      else (state ? ((made.states ??= {})[state] ??= {}) : made.props)[property] = valueOf(property, raw);
      if (/^(?:source|icon)$/.test(property) && !bound && raw.trim()) sources.add(raw.trim());
      if (/^(?:text|label|prompt|title)$/.test(property) && !bound && raw.trim()) words.add(raw);
    };
    for (const [name, raw] of Object.entries(node.attributes)) {
      if (/^xmlns(?::|$)/.test(name) || /:/.test(name)) continue;
      if (name === 'id') raw && ((made.id = raw), parts.push(raw));
      else if (name === 'includeIn') made.only = list(raw);
      else if (name === 'excludeFrom') made.except = list(raw);
      else put(name, raw);
    }
    for (const child of node.children) {
      const [childPrefix, childName] = split(child.name);
      if (isEditor(childPrefix)) {
        if (childName === 'Declarations') child.children.forEach(readMotion);
        continue;
      }
      // A property holds its value as elements and says nothing itself. `<game:ui.Coin>` is a class with its namespaces.
      const isValue = child.children.length > 0 && !Object.keys(child.attributes).length && !/\.[A-Z]/.test(childName);
      if (/^[a-z]/.test(childName) && (isEui(childPrefix) || isValue)) readProperty(made, childName, child);
      else if (/^(?:Array|ArrayCollection)$/.test(childName)) (made.slots ??= {}).items = itemsOf(child);
      else made.children.push(readNode(child));
    }
    return made;
  }

  /** The items of a list that the skin itself holds: objects of attributes, or words. */
  function itemsOf(node) {
    const [, local] = split(node.name);
    if (/^(?:Array|ArrayCollection|dataProvider|source)$/.test(local)) return node.children.flatMap(itemsOf);
    if (/^(?:String|Number)$/.test(local)) return [];
    return [
      Object.fromEntries(
        Object.entries(node.attributes)
          .filter(([name]) => !name.includes(':'))
          .map(([name, value]) => [name, valueOf(name, value)])
      )
    ];
  }

  /** `<e:layout>`, `<e:viewport>`, `<e:skinName>` and the like hold the value of a property as elements. */
  function readProperty(owner, given, node) {
    const [name, state] = given.split('.');
    if (name === 'skinName' || name === 'itemRendererSkinName') {
      const inside = node.children.find(one => split(one.name)[1] === 'Skin');
      if (inside) {
        const skin = readSkinNode(inside);
        inline.push(skin);
        (owner.slots ??= {})[name] = skin;
      }
      return;
    }
    if (name === 'dataProvider') {
      (owner.slots ??= {}).items = itemsOf(node);
      return;
    }
    const values = node.children.map(readNode);
    if (!values.length) return;
    const target = state ? ((owner.states ??= {})[state] ??= {}) : (owner.slots ??= {});
    target[name] = name === 'elementsContent' || values.length > 1 ? values : values[0];
  }

  const childOf = (node, name) => node.children.find(one => split(one.name)[1] === name);
  /** What a tween or a step of one says: written as text, or as an object inside of it, where `{12}` is a number too. */
  function propsOf(step) {
    if (step.attributes.props) return looseObject(step.attributes.props);
    const held = childOf(step, 'props')?.children[0];
    return (
      held &&
      Object.fromEntries(
        Object.entries(held.attributes)
          .filter(([name]) => !name.includes(':'))
          .map(([name, value]) => [name, valueOf(name, still(value))])
      )
    );
  }
  /**
   * Whether the older engine shows a tween otherwise than it is written. It keeps a number in `<e:Object x="10"/>` as
   * text, and what stands at a text does not move: the next step has it wait, and jump at its end.
   */
  function jumps(steps) {
    const texts = new Set();
    return steps.some(step => {
      const held = !step.attributes.props && childOf(step, 'props')?.children[0],
        props = Object.entries((held && held.attributes) || {}),
        stands =
          split(step.name)[1] === 'To' &&
          Number(step.attributes.duration) > 0 &&
          props.some(([name]) => texts.has(name));
      for (const [name, value] of props) texts[/^\s*\{/.test(value) ? 'delete' : 'add'](name);
      return stands;
    });
  }

  function readMotion(node) {
    const [, local] = split(node.name);
    if (local !== 'TweenGroup') return;
    motions.push({
      id: node.attributes.id,
      line: node.line,
      items: node.children.map(item => {
        const within = childOf(item, 'paths'),
          steps = (
            within
              ? within.children.flatMap(one => (split(one.name)[1] === 'Array' ? one.children : [one]))
              : item.children
          ).filter(one => /^(?:To|Set|Wait|Tick)$/.test(split(one.name)[1]));
        return {
          target: (item.attributes.target ?? '').replace(/[{}]/g, ''),
          ...((item.attributes.loop ?? String(propsOf(item)?.loop)) === 'true' && { loop: true }),
          ...(jumps(steps) && { jumps: true }),
          steps: steps.map(step => ({
            do: split(step.name)[1].toLowerCase(),
            ...(step.attributes.duration && { ms: Number(step.attributes.duration) }),
            ...(step.attributes.ease && { ease: step.attributes.ease }),
            ...(propsOf(step) && { props: propsOf(step) })
          }))
        };
      })
    });
  }

  function readSkinNode(node) {
    const { class: name, states, ...size } = node.attributes;
    const made = readNode({ ...node, attributes: size });
    return {
      ...(name && { class: name }),
      ...(states && { states: list(states) }),
      ...{ line: made.line, props: made.props, children: made.children },
      ...(made.states && { changes: made.states }),
      ...(made.slots && { slots: made.slots }),
      ...(made.custom && { custom: made.custom })
    };
  }

  const skin = readSkinNode(root);
  return {
    file,
    ...skin,
    parts: [...new Set(parts)],
    motions,
    sources: [...sources],
    words: [...words],
    inline: inline.length
  };
}

/** Every node of a skin with the nodes around it, inline skins and viewports included. */
export function eachNode(skin, visit) {
  (function walk(node, path) {
    for (const child of node.children ?? []) visit(child, path), walk(child, [...path, child]);
    for (const value of Object.values(node.slots ?? {}))
      for (const one of [value].flat())
        if (one && typeof one === 'object') one.kind && visit(one, path), walk(one, [...path, one]);
  })(skin, []);
}
