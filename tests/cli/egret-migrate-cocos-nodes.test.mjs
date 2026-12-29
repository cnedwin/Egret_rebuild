// SPDX-License-Identifier: Apache-2.0
// How `egret-migrate rewrite` reads the scenes and prefabs of Cocos Creator 3.8. Each test makes small files of its own,
// written the way the editor writes them, and looks at the tree that comes out.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { readTree } from '../../tools/egret-migrate/origins/cocos3/nodes.mjs';
import {
  add,
  change,
  colour,
  hang,
  inEnglish,
  info,
  listOf,
  nested,
  node,
  part,
  prefabText as prefab,
  quat,
  ref as asset,
  sceneText as scene,
  size,
  small,
  target,
  vec2,
  vec3
} from '../fixtures/migrate-cocos/editor.mjs';

/**
 * Reads the first of some files. In place of the ids of the editor stand names: `Star` is `Star.prefab` or `Star.anim`, a
 * script is `script:Star`, and whatever is `lost` is not there.
 */
function read(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cocos-nodes-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(root, name), text);
  const at = id => {
    if (id === 'lost') return undefined;
    const file = [`${id}.prefab`, `${id}.anim`].find(name => name in files);
    return { id, file: file ?? `${id}.png`, kind: file?.endsWith('.anim') ? 'clip' : file ? 'prefab' : 'frame' };
  };
  const script = type => {
    const name = /^script:(\w+)$/.exec(type)?.[1];
    return name && { file: `${name}.ts`, class: name, id: `${name}-id` };
  };
  return readTree(Object.keys(files)[0], { root }, { at, script });
}

/** Every node of a tree by its path. */
const byPath = ({ root }) => {
  const found = {};
  (function look(one) {
    found[one.path] = one;
    one.children.forEach(look);
  })(root);
  return found;
};
const typesOf = one => one.parts.map(part => part.type);
const propsOf = (one, type) => one.parts.find(part => part.type === type).props;

test('a prefab becomes a tree that says where everything stands', t => {
  const text = prefab(
      node('Card', {
        parts: [
          part('cc.UITransform', { _contentSize: size(200, 100), _anchorPoint: vec2(0.5, 1) }),
          part('cc.UIOpacity', { _opacity: 128 })
        ],
        children: [
          node('icon', { _lpos: vec3(10, -20), _lscale: vec3(2, 2, 1), _lrot: quat(90), _euler: vec3(0, 0, 90) }),
          // A text may hold anything that could be taken for the end of an object.
          node('text', { parts: [part('cc.Label', { _string: 'a "{[\\\n}]', _fontSize: 20 })] }),
          node('gone', { _active: false, parts: [part('cc.UIOpacity', { _enabled: false, _opacity: 0 })] })
        ]
      })
    ),
    lines = text.split('\n'),
    tree = read(t, { 'Card.prefab': text }),
    { root } = tree,
    [icon, label, gone] = root.children;
  assert.deepEqual([tree.file, tree.kind, tree.problems], ['Card.prefab', 'prefab', []]);
  assert.deepEqual(
    { ...root, parts: root.parts.map(({ type, enabled }) => [type, enabled]), children: root.children.length },
    {
      ...{ id: 1, line: 10, name: 'Card', path: 'Card', active: true, layer: 1 << 25 },
      ...{ pos: [0, 0, 0], scale: [1, 1, 1], euler: [0, 0, 0], size: [200, 100], anchor: [0.5, 1], opacity: 128 },
      ...{ usedBy: [], children: 3 },
      parts: [
        ['cc.UITransform', true],
        ['cc.UIOpacity', true]
      ]
    }
  );
  assert.deepEqual([icon.path, icon.pos, icon.scale, icon.euler], ['Card/icon', [10, -20, 0], [2, 2, 1], [0, 0, 90]]);
  assert.deepEqual([icon.size, icon.anchor, icon.opacity], [[0, 0], [0.5, 0.5], 255]);
  assert.deepEqual([gone.active, gone.parts[0].enabled, gone.opacity], [false, false, 255]);
  assert.deepEqual(tree.words, ['a "{[\\\n}]']);
  // Every node and part says on which line it begins.
  for (const one of Object.values(byPath(tree))) {
    assert.equal(lines[one.line - 1], '  {');
    assert.equal(lines[one.line + 1], `    "_name": "${one.name}",`);
    for (const { line, type } of one.parts) assert.equal(lines[line], `    "__type__": "${type}",`);
  }
  assert.equal(new Set([root, icon, label, gone].map(one => one.line)).size, 4);
});

test('a scene has no name in the paths, and what has the same name is numbered', t => {
  const star = () => node('star', { children: [node('light')] }),
    sounds = [part('cc.AudioSource', { _volume: 1 }), part('cc.AudioSource', { _volume: 0.5 })],
    stage = node('Canvas', {
      children: [star(), star()],
      parts: [...sounds, part('script:Main', { loud: sounds[1] })]
    }),
    tree = read(t, { 'main.scene': scene([stage, node('top')]) }),
    found = byPath(tree);
  assert.deepEqual([tree.kind, tree.root.name, tree.root.path], ['scene', 'main', '']);
  assert.deepEqual(Object.keys(found), [
    '',
    ...['Canvas', 'Canvas/star', 'Canvas/star/light', 'Canvas/star#2', 'Canvas/star#2/light', 'top']
  ]);
  assert.equal(found['Canvas/star#2'].name, 'star');
  assert.deepEqual(typesOf(found.Canvas), ['cc.AudioSource', 'cc.AudioSource', 'Main']);
  assert.deepEqual(propsOf(found.Canvas, 'Main'), { loud: { node: 'Canvas', part: 'cc.AudioSource#2' } });
});

test('what is filled in for a part is told in plain words', t => {
  const title = part('cc.Label', { _string: 'Hi' }),
    list = node('list', { parts: [title] }),
    coins = { __type__: 'Prize', _name: 'coins', count: 3, icon: asset('coin@f9941', 'cc.SpriteFrame'), at: list },
    sprite = part('cc.Sprite', {
      ...{ _color: colour(255, 128, 0), _spriteFrame: asset('panel@f9941', 'cc.SpriteFrame'), _type: 1 },
      ...{ _fillCenter: vec2(0.5, 0), _atlas: null, _prefab: info('old') }
    }),
    particles = part('cc.ParticleSystem2D', {
      totalParticles: 10,
      _totalParticles: 150,
      _endColor: colour(1, 2, 3, 4)
    }),
    script = part('script:Shop', {
      ...{ id: 7, title, list, rows: [list, null], prizes: [coins], _speed: 2, _prefab: asset('Row', 'cc.Prefab') },
      ...{ area: size(3, 4), at: vec3(1, 2, 3), turn: quat(0) }
    }),
    shop = node('Shop', { parts: [sprite, particles, script], children: [list] }),
    tree = read(t, { 'Shop.prefab': prefab(shop) }),
    [picture, sparks, own] = tree.root.parts;
  assert.deepEqual(picture.props, {
    ...{ color: '#ff8000', spriteFrame: { asset: 'panel@f9941' }, type: 1, fillCenter: [0.5, 0], atlas: null }
  });
  assert.deepEqual(sparks.props, { totalParticles: 150, endColor: '#01020304' });
  assert.deepEqual([own.type, own.script], ['Shop', { file: 'Shop.ts', class: 'Shop' }]);
  assert.deepEqual(own.props, {
    ...{ id: 7, title: { node: 'Shop/list', part: 'cc.Label' }, list: { node: 'Shop/list' } },
    rows: [{ node: 'Shop/list' }, null],
    prizes: [{ name: 'coins', count: 3, icon: { asset: 'coin@f9941' }, at: { node: 'Shop/list' } }],
    ...{ speed: 2, prefab: { asset: 'Row' }, area: [3, 4], at: [1, 2, 3], turn: [0, 0, 0, 1] }
  });
  assert.deepEqual([tree.scripts, tree.assets], [['Shop-id'], ['panel@f9941', 'coin@f9941', 'Row']]);
});

test('a button says what it calls, and on which node', t => {
  const event = more => ({ __type__: 'cc.ClickEvent', target: null, component: '', _componentId: '', ...more }),
    home = node('Home', { parts: [part('script:Home', { opened: false })] }),
    button = node('go', {
      parts: [
        part('cc.Button', {
          clickEvents: [
            event({ target: home, _componentId: 'script:Home', handler: 'onGo', customEventData: 'left' }),
            event({ target: home, component: 'Home', handler: 'onOld', customEventData: '' }),
            event({ target: home, _componentId: 'cc.Animation', handler: 'play' }),
            event({ _componentId: 'script:Home', handler: 'onLost' })
          ]
        }),
        part('script:Slide', {
          slideEvents: [event({ target: home, _componentId: 'script:Home', handler: 'onSlide' })]
        })
      ]
    });
  home._children.push(button);
  const tree = read(t, { 'Home.prefab': prefab(home) }),
    [go] = tree.root.children;
  assert.deepEqual(propsOf(go, 'cc.Button').clickEvents, [
    { node: 'Home', part: 'Home', method: 'onGo', data: 'left' },
    { node: 'Home', part: 'Home', method: 'onOld' },
    { node: 'Home', part: 'cc.Animation', method: 'play' },
    { node: null, part: 'Home', method: 'onLost' }
  ]);
  assert.deepEqual(propsOf(go, 'Slide').slideEvents, [{ node: 'Home', part: 'Home', method: 'onSlide' }]);
  assert.deepEqual(tree.root.usedBy, [{ click: 'Home/go' }]);
  assert.deepEqual(inEnglish(tree.problems), [
    `Home.prefab:${go.line}: \`Home/go\` has an event for \`onLost\` of \`Home\` that names no node.`
  ]);
});

test('every node says who uses it', t => {
  const track = way => ({ __type__: 'cc.animation.HierarchyPath', path: way }),
    clip = listOf({ __type__: 'cc.AnimationClip', _tracks: [track('box/lid'), track('box/none')] }),
    pop = asset('pop', 'cc.AnimationClip'),
    lid = node('lid'),
    box = node('box', { children: [lid] }),
    twin = node('box', { children: [node('lid')] }),
    label = part('cc.Label', { _string: '' }),
    text = node('text', { parts: [label] }),
    chest = part('script:Chest', { lids: [lid, lid], rows: [{ __type__: 'Row', label }] }),
    tree = read(t, {
      'Chest.prefab': prefab(
        node('Chest', {
          children: [box, twin, text],
          parts: [
            chest,
            part('cc.Animation', { _clips: [pop, null], _defaultClip: pop }),
            part('cc.Widget', { _target: box })
          ]
        })
      ),
      'pop.anim': clip
    }),
    found = byPath(tree);
  assert.deepEqual(found.Chest.usedBy, [{ clip: 'pop' }]);
  assert.deepEqual(found['Chest/box/lid'].usedBy, [{ script: 'Chest', prop: 'lids' }, { clip: 'pop' }]);
  assert.deepEqual(found['Chest/text'].usedBy, [{ script: 'Chest', prop: 'rows' }]);
  for (const other of ['Chest/box', 'Chest/box#2', 'Chest/box#2/lid']) assert.deepEqual(found[other].usedBy, []);
  assert.deepEqual([tree.clips, tree.assets], [['pop'], []]);
  assert.deepEqual(inEnglish(tree.problems), [
    `Chest.prefab:${tree.root.line}: \`Chest\` plays \`pop.anim\`, which moves \`box/none\`, and there is no such node.`
  ]);
});

test('the words on the screen are the ones a player reads', t => {
  const says = (type, string) => node(type, { parts: [part(`cc.${type}`, { _string: string })] }),
    texts = [says('Label', 'Play'), says('Label', 'Play'), says('Label', ''), says('EditBox', 'name')],
    rich = says('RichText', '<color=#ff0000>Level</color> <b>3</b><br/>again');
  assert.deepEqual(read(t, { 'Texts.prefab': prefab(node('Texts', { children: [...texts, rich] })) }).words, [
    ...['Play', 'name', 'Level 3\nagain']
  ]);
});

test('what is not there is told, and the rest is read all the same', t => {
  const taken = part('cc.Label', { _string: 'old' }),
    away = asset('lost', 'cc.SpriteFrame'),
    page = node('Page', {
      parts: [
        part('9f3aB', { speed: 1 }),
        part('cc.MissingScript'),
        part('script:Page', { text: taken, icons: [away, away] })
      ],
      children: [nested('lost', 'one', { propertyOverrides: [change(['lost'], ['_name'], 'ad')] })]
    }),
    tree = read(t, { 'Page.prefab': prefab(page) }),
    say = (one, words) => `Page.prefab:${one.line}: \`${one.path}\` ${words}.`,
    { root } = tree,
    [ad] = root.children;
  assert.deepEqual(inEnglish(tree.problems), [
    say(root, 'has a part whose script is not in the project: 9f3aB'),
    say(root, 'has a part whose script is not in the project: cc.MissingScript'),
    say(ad, 'stands for a prefab that the project does not have: lost'),
    say(root, 'has something for `text` of its `Page` that is not there any more'),
    say(root, 'uses an asset that is not in the project: lost')
  ]);
  assert.deepEqual([ad.path, ad.pos, ad.scale, ad.parts, ad.children], ['Page/ad', [0, 0, 0], [1, 1, 1], [], []]);
  assert.deepEqual([root.parts[0].type, root.parts[0].props], ['9f3aB', { speed: 1 }]);
  assert.deepEqual(propsOf(root, 'Page'), { text: null, icons: [{ asset: 'lost' }, { asset: 'lost' }] });
});

/** A prefab with a picture, a text and a script that holds the picture. */
const star = () => {
  const light = node('light', { parts: [part('cc.Sprite', { _color: colour(255, 255, 255), _spriteFrame: null })] });
  return node('Star', {
    parts: [
      part('cc.UITransform', { _contentSize: size(40, 40), _anchorPoint: vec2(0.5, 0.5) }),
      part('script:Star', { light, costs: [1, 2, 3], hears: [], owner: null })
    ],
    children: [light, node('text', { parts: [part('cc.Label', { _string: '0', _fontSize: 20 })] })]
  });
};

test('a prefab in a prefab is opened in its place, with what is different there', t => {
  const page = node('Page'),
    badge = node('badge', { _prefab: null, children: [node('dot')] }),
    small = nested('Star', 'three', { propertyOverrides: [change(['Star'], ['_name'], 'small')] }),
    first = nested('Star', 'one', {
      mountedChildren: [hang(['light'], badge, small)],
      mountedComponents: [add(['light'], part('cc.BlockInputEvents'))],
      removedComponents: [target(['text:Label'])],
      propertyOverrides: [
        change(['Star'], ['_name'], 'first'),
        change(['Star'], ['_lpos'], vec3(5, 6)),
        change(['Star:UITransform'], ['_contentSize'], size(80, 90)),
        change(['light'], ['_active'], false),
        // Some editors leave the kind of a value out.
        change(['light:Sprite'], ['_color'], { r: 1, g: 2, b: 3, a: 255 }),
        change(['light:Sprite'], ['_spriteFrame'], asset('gold@f9941', 'cc.SpriteFrame')),
        change(['Star:Star'], ['costs', 'length'], 2),
        change(['Star:Star'], ['costs', '1'], 20),
        change(['Star:Star'], ['costs', '2'], 30),
        change(['Star:Star'], ['hears', 'length'], 1),
        change(['Star:Star'], ['hears', '0'], page),
        change(['Star:Star'], ['owner'], page),
        // What these are about was taken out of the prefab since.
        change(['none'], ['_active'], false),
        change(['light'], ['none', 'x'], 1),
        change(['Star:Star'], ['costs', '0', 'none', 'x'], 1)
      ]
    });
  page._children.push(first, nested('Star', 'two', {}));
  const tree = read(t, { 'Page.prefab': prefab(page), 'Star.prefab': prefab(star()) }),
    found = byPath(tree),
    top = found['Page/first'],
    light = found['Page/first/light'],
    other = found['Page/Star'];
  assert.deepEqual(tree.problems, []);
  assert.deepEqual(Object.keys(found), [
    ...['Page', 'Page/first', 'Page/first/light', 'Page/first/light/badge', 'Page/first/light/badge/dot'],
    ...['Page/first/light/small', 'Page/first/light/small/light', 'Page/first/light/small/text', 'Page/first/text'],
    ...['Page/Star', 'Page/Star/light', 'Page/Star/text']
  ]);
  assert.deepEqual([top.name, top.pos, top.size, top.prefab], ['first', [5, 6, 0], [80, 90], 'Star.prefab']);
  assert.deepEqual([light.active, typesOf(light)], [false, ['cc.Sprite', 'cc.BlockInputEvents']]);
  assert.deepEqual(propsOf(light, 'cc.Sprite'), { color: '#010203', spriteFrame: { asset: 'gold@f9941' } });
  assert.deepEqual(found['Page/first/text'].parts, []);
  assert.deepEqual(propsOf(top, 'Star'), {
    ...{ light: { node: 'Page/first/light' }, costs: [1, 20], hears: [{ node: 'Page' }], owner: { node: 'Page' } }
  });
  assert.deepEqual(found.Page.usedBy, [
    { script: 'Star', prop: 'hears' },
    { script: 'Star', prop: 'owner' }
  ]);
  assert.deepEqual(tree.assets, ['Star', 'gold@f9941']);
  // The other one is as the prefab is.
  assert.deepEqual(propsOf(other, 'Star'), {
    ...{ light: { node: 'Page/Star/light' }, costs: [1, 2, 3], hears: [], owner: null }
  });
  assert.deepEqual([other.size, found['Page/Star/light'].active], [[40, 40], true]);
  // What a prefab brings is found through the node that stands for it. What was put in has a place of its own.
  const [sprite, blocker] = light.parts,
    put = found['Page/first/light/badge'];
  assert.deepEqual([light.id, sprite.id], [`${top.id}/light`, `${top.id}/light/cc.Sprite`]);
  assert.deepEqual([light.line, sprite.line, light.prefab], [top.line, top.line, 'Star.prefab']);
  assert.deepEqual([typeof put.id, typeof blocker.id, put.prefab], ['number', 'number', undefined]);
  assert.ok(put.line > top.line && blocker.line > top.line);
});

test('a prefab in a prefab in a prefab: whoever is further out has the last word', t => {
  const row = nested('Star', 'inRow', {
      mountedChildren: [hang(['Star'], node('extra'))],
      mountedComponents: [add(['text'], part('cc.BlockInputEvents'))],
      propertyOverrides: [
        change(['Star'], ['_name'], 'star'),
        change(['text:Label'], ['_string'], 'row'),
        change(['text:Label'], ['_fontSize'], 30)
      ]
    }),
    top = nested('Row', 'inMain', {
      removedComponents: [target(['inRow', 'cc.BlockInputEvents'])],
      propertyOverrides: [
        change(['Row'], ['_name'], 'top'),
        change(['inRow', 'text:Label'], ['_string'], 'main'),
        change(['inRow', 'extra'], ['_active'], false),
        // The row itself has nothing by that id.
        change(['text:Label'], ['_string'], 'nobody')
      ]
    }),
    tree = read(t, {
      'main.scene': scene([top, nested('Row', 'again', {})]),
      'Row.prefab': prefab(node('Row', { children: [row] })),
      'Star.prefab': prefab(star())
    }),
    found = byPath(tree),
    [ours, theirs] = [found['top/star/text'], found['Row/star/text']];
  assert.deepEqual(propsOf(ours, 'cc.Label'), { string: 'main', fontSize: 30 });
  assert.deepEqual(propsOf(theirs, 'cc.Label'), { string: 'row', fontSize: 30 });
  assert.deepEqual([typesOf(ours), typesOf(theirs)], [['cc.Label'], ['cc.Label', 'cc.BlockInputEvents']]);
  assert.deepEqual([found['top/star/extra'].active, found['Row/star/extra'].active], [false, true]);
  assert.deepEqual([found.top.prefab, found['top/star'].prefab], ['Row.prefab', 'Star.prefab']);
  assert.deepEqual([found['top/star/light'].prefab, found['top/star/extra'].prefab], ['Star.prefab', 'Row.prefab']);
  assert.equal(found['top/star/light'].id, `${found.top.id}/star/light`);
  assert.deepEqual([...tree.assets, ...tree.words], ['Row', 'Star', 'main', 'row']);
});

test('a script can hold what is inside of a prefab, and one inside can hold what is in another', t => {
  const script = part('script:Page', { light: null, texts: [null, null] }),
    one = nested('Star', 'one', { propertyOverrides: [change(['Star'], ['_name'], 'a')] }),
    two = nested('Star', 'two', { propertyOverrides: [change(['Star'], ['_name'], 'b')] }),
    page = node('Page', { parts: [script], children: [one, two] }),
    reach = (source, from, propertyPath, to, id) => ({
      ...{ __type__: 'cc.TargetOverrideInfo', source, sourceInfo: from && target(from), propertyPath },
      ...{ target: to, targetInfo: target(id) }
    });
  page._prefab.targetOverrides = [
    reach(script, null, ['light'], one, ['light']),
    reach(script, null, ['texts', '1'], two, ['text:Label']),
    reach(two, ['Star:Star'], ['owner'], one, ['Star']),
    // The list is empty in the prefab.
    reach(two, ['Star:Star'], ['hears', '0'], two, ['text']),
    // Whatever these were about is not there any more.
    reach(null, null, ['light'], null, ['light']),
    reach(script, null, ['light'], one, ['none'])
  ];
  const found = byPath(read(t, { 'Page.prefab': prefab(page), 'Star.prefab': prefab(star()) }));
  assert.deepEqual(propsOf(found.Page, 'Page'), {
    light: { node: 'Page/a/light' },
    texts: [null, { node: 'Page/b/text', part: 'cc.Label' }]
  });
  const { owner, hears } = propsOf(found['Page/b'], 'Star');
  assert.deepEqual([owner, hears], [{ node: 'Page/a' }, [{ node: 'Page/b/text' }]]);
  assert.deepEqual(found['Page/a'].usedBy, [{ script: 'Star', prop: 'owner' }]);
  assert.deepEqual(found['Page/a/light'].usedBy, [
    { script: 'Page', prop: 'light' },
    { script: 'Star', prop: 'light' }
  ]);
});

test('files of the first editors of Cocos 3 name what is different in another way', t => {
  const older = nested('Star', 'one', {
      mountedChildren: [],
      propertyOverrides: [
        change(['Star'], ['name'], 'old'),
        change(['Star'], ['position'], vec3(7, 8, 9)),
        change(['Star'], ['rotation'], quat(-30)),
        change(['text:Label'], ['string'], 'old')
      ],
      removedComponents: []
    }),
    found = byPath(read(t, { 'main.scene': scene([older]), 'Star.prefab': prefab(star()) }));
  assert.deepEqual(
    [found.old.pos, found.old.euler.map(Math.round)],
    [
      [7, 8, 9],
      [0, 0, -30]
    ]
  );
  assert.equal(propsOf(found['old/text'], 'cc.Label').string, 'old');
});

test('a node is turned as the engine draws it, in the degrees that somebody typed', t => {
  const turned = [
    node('typed', { _lrot: quat(450), _euler: vec3(0, 0, 450) }),
    node('left behind', { _lrot: quat(45), _euler: vec3() }),
    // The same as half a turn in the plane.
    node('over', { _lrot: quat(180), _euler: vec3(180, 180, 0) }),
    node('mirrored', { _lrot: small('Quat', { x: 0, y: 1, z: 0, w: 0 }), _euler: vec3(0, 180, 0) })
  ];
  const { root } = read(t, { 'Turned.prefab': prefab(node('Turned', { children: turned })) });
  assert.deepEqual(
    root.children.map(one => one.euler.map(value => Math.round(value * 1e6) / 1e6)),
    [
      [0, 0, 450],
      [0, 0, 45],
      [0, 0, 180],
      [0, 180, 0]
    ]
  );
});
