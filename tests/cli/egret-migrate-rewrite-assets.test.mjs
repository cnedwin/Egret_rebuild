// SPDX-License-Identifier: Apache-2.0
// How `egret-migrate rewrite` brings the pictures, sounds, fonts and armatures of a classic project over. Each test
// writes the few files that it is about, all of them made here, and reads what was made of them with other tools.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { PNG } from 'pngjs';
import { takeAssets } from '../../tools/egret-migrate/rewrite/assets.mjs';
import { namesToAsk } from '../../tools/egret-migrate/rewrite/drawn.mjs';
import { createNames } from '../../tools/egret-migrate/rewrite/pictures.mjs';
import { readResources } from '../../tools/egret-migrate/rewrite/resources.mjs';
import { takeSkeletons } from '../../tools/egret-migrate/rewrite/skeletons.mjs';
import { createBonesRig } from '../../Wing/server/motionforge/lib/pose.mjs';

/** Pictures are drawn with letters here: each is a colour, and a dot is clear. */
const COLOURS = { a: [200, 40, 40, 255], b: [40, 200, 40, 255], c: [40, 40, 200, 128], '.': [0, 0, 0, 0] };
function draw(rows) {
  const png = new PNG({ width: rows[0].length, height: rows.length });
  [...rows.join('')].forEach((letter, index) => png.data.set(COLOURS[letter], index * 4));
  return PNG.sync.write(png);
}
function lettersOf(file) {
  const { width, height, data } = PNG.sync.read(fs.readFileSync(file)),
    letters = Object.entries(COLOURS),
    at = index => letters.find(([, colour]) => colour.every((part, i) => part === data[index * 4 + i]))?.[0] ?? '?';
  return Array.from({ length: height }, (_, row) =>
    Array.from({ length: width }, (_, column) => at(row * width + column)).join('')
  );
}

const list = (resources, groups = []) => ({ groups, resources });
/** Brings the resources of a small project over, and gives back what came of them and the new folder. */
async function bring(t, files, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'egret5-assets-')),
    owner = path.join(dir, 'old'),
    out = path.join(dir, 'new');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(owner, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      typeof content === 'string' || content instanceof Uint8Array ? content : JSON.stringify(content)
    );
  }
  const say = en => en,
    resources = readResources(owner),
    assets = await takeAssets({ owner, resources, out, projectId: 'stall', say, ...options }),
    problems = [...resources.problems, ...assets.problems],
    actors = takeSkeletons({ owner, resources, assets, projectId: 'stall', say, problems });
  const fileOf = name => path.join(out, 'assets', assets.pictures.get(name).file);
  return { out, resources, assets, actors, problems, fileOf };
}

test('a part of a sheet is a picture of its own again, with the clear border that the sheet had left out', async t => {
  const { assets, fileOf } = await bring(t, {
    'resource/assets/ui.png': draw(['......', '.abc..', '.cba..', '....b.']),
    'resource/assets/ui.json': {
      file: 'ui.png',
      frames: {
        lamp_png: { x: 1, y: 1, w: 3, h: 2, offX: 2, offY: 1, sourceW: 6, sourceH: 4 },
        dot_png: { x: 4, y: 3, w: 1, h: 1 }
      }
    },
    'resource/default.res.json': list([{ name: 'ui_json', type: 'sheet', url: 'assets/ui.json' }])
  });
  assert.deepEqual(lettersOf(fileOf('lamp_png')), ['......', '..abc.', '..cba.', '......']);
  assert.deepEqual(lettersOf(fileOf('dot_png')), ['b']);
  // Its parts have slots, and it has none itself. A game asks for a part by either of two names.
  assert.deepEqual(
    assets.slots.map(slot => slot.id),
    ['lamp_png', 'dot_png']
  );
  assert.equal(assets.pictures.get('ui_json.lamp_png').id, 'lamp_png');
  assert.equal(assets.origins.lamp_png.from, 'resource/assets/ui.png#lamp_png');
});

test('the borders of a picture that stretches are counted from its own four edges', async t => {
  const { assets } = await bring(t, {
    'resource/assets/ui.png': draw(['aaaaaaaa', 'aaaaaaaa', 'aaaaaaaa', 'aaaaaaaa']),
    'resource/assets/ui.json': {
      file: 'ui.png',
      frames: {
        panel_png: { x: 0, y: 0, w: 8, h: 4, offX: 1, offY: 2, sourceW: 12, sourceH: 10, scale9grid: '4,3,2,5' }
      }
    },
    'resource/assets/frame.png': draw(['aaaaaa', 'aaaaaa', 'aaaaaa', 'aaaaaa', 'aaaaaa']),
    'resource/default.res.json': list([
      { name: 'ui_json', type: 'sheet', url: 'assets/ui.json' },
      { name: 'frame_png', type: 'image', url: 'assets/frame.png', scale9grid: '1,2,3,1' }
    ])
  });
  // Left, top, right and bottom: a grid names the middle by its corner and its size.
  assert.deepEqual(assets.pictures.get('panel_png').slice, [4, 3, 6, 2]);
  assert.deepEqual(assets.pictures.get('frame_png').slice, [1, 2, 2, 2]);
});

/** Where the dots of each pass begin and how far apart they are, for a picture that shows by and by. */
const PASSES = [
  ...[
    [0, 0, 8, 8],
    [4, 0, 8, 8],
    [0, 4, 4, 8],
    [2, 0, 4, 4]
  ],
  ...[
    [0, 2, 2, 4],
    [1, 0, 2, 2],
    [0, 1, 1, 2]
  ]
];
/** A picture whose dots are numbers of colours in a table, as the tools write it that make pictures small. */
function withTable(rows, passes = [[0, 0, 1, 1]]) {
  const chunk = (type, data) => {
      const body = Buffer.concat([Buffer.from(type, 'latin1'), data]),
        size = Buffer.alloc(4),
        sum = Buffer.alloc(4);
      size.writeUInt32BE(data.length);
      sum.writeUInt32BE(crc32(body));
      return Buffer.concat([size, body, sum]);
    },
    letters = Object.keys(COLOURS),
    head = Buffer.alloc(13),
    every = (list, first, step) => list.filter((_, index) => index >= first && (index - first) % step === 0),
    lines = passes.flatMap(([left, top, across, down]) =>
      every(rows, top, down)
        .map(row => every([...row], left, across))
        .filter(row => row.length)
    );
  head.writeUInt32BE(rows[0].length, 0);
  head.writeUInt32BE(rows.length, 4);
  head.set([8, 3, 0, 0, passes.length > 1 ? 1 : 0], 8);
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', head),
    chunk('PLTE', Buffer.from(letters.flatMap(letter => COLOURS[letter].slice(0, 3)))),
    chunk('tRNS', Buffer.from(letters.map(letter => COLOURS[letter][3]))),
    chunk('IDAT', deflateSync(Buffer.from(lines.flatMap(row => [0, ...row.map(one => letters.indexOf(one))])))),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

test('a sheet that was made small with a table of colours is cut with every colour as it was', async t => {
  const rows = ['ab..cabca', 'c.bacc.ba', 'bbca..abc', 'a.b.cabcc', 'cba.abbca', 'abcabcabc'];
  for (const passes of [undefined, PASSES]) {
    const { fileOf } = await bring(t, {
      'resource/assets/ui.png': withTable(rows, passes),
      'resource/assets/ui.json': { file: 'ui.png', frames: { sign_png: { x: 1, y: 1, w: 8, h: 5 } } },
      'resource/default.res.json': list([{ name: 'ui_json', type: 'sheet', url: 'assets/ui.json' }])
    });
    assert.deepEqual(
      lettersOf(fileOf('sign_png')),
      rows.slice(1).map(row => row.slice(1))
    );
  }
});

test('files get names in plain letters that stay apart on every system', () => {
  const names = createNames();
  assert.equal(names('Button', 'Lamp', '.png'), 'Button/Lamp.png');
  // Windows and macOS take both of these for the same file.
  assert.equal(names('button', 'lamp', '.png'), 'Button/lamp-2.png');
  const [lantern, light] = [names('界面', '灯笼', '.png'), names('界面', '灯火', '.png')];
  for (const name of [lantern, light]) assert.match(name, /^[\w./-]+\.png$/);
  assert.notEqual(lantern, light);
});

test('each file becomes a slot under the name that the game knows it by, and music is told from sounds', async t => {
  // Half a minute of sound, at 100 bytes a second.
  const long = Buffer.alloc(3044);
  long.write('RIFF');
  long.writeUInt32LE(100, 28);
  const { out, assets } = await bring(t, {
    'resource/assets/lamp.png': draw(['ab', 'c.']),
    'resource/sound/ring.mp3': 'a short sound',
    'resource/sound/night.mp3': 'a long one',
    'resource/sound/stall-bgm.mp3': 'and another',
    'resource/sound/rain.wav': long,
    'resource/default.res.json': list([
      { name: 'lamp_png', type: 'image', url: 'assets/lamp.png' },
      { name: 'ring_mp3', type: 'sound', url: 'sound/ring.mp3' },
      { name: 'night_mp3', type: 'sound', url: 'sound/night.mp3', soundType: 'music' },
      { name: 'stall-bgm', type: 'sound', url: 'sound/stall-bgm.mp3' },
      { name: 'rain_wav', type: 'sound', url: 'sound/rain.wav' }
    ])
  });
  assert.deepEqual(
    assets.slots.map(({ id, label, kind }) => [id, label, kind]),
    [
      ['lamp_png', 'lamp_png', 'sprite2d'],
      ['ring_mp3', 'ring_mp3', 'audio_sfx'],
      ['night_mp3', 'night_mp3', 'audio_bgm'],
      // Wing plays the first slot whose name ends in -bgm by itself, which is for the game to say here.
      ['stall-bgm-music', 'stall-bgm', 'audio_bgm'],
      ['rain_wav', 'rain_wav', 'audio_bgm']
    ]
  );
  for (const { url, file } of assets.slots) {
    assert.equal(url, `/games-live/stall/${file}`);
    assert.ok(fs.existsSync(path.join(out, file)), file);
  }
  assert.equal(assets.ids.get('stall-bgm'), 'stall-bgm-music');
  assert.equal(fs.readFileSync(path.join(out, assets.slots[1].file), 'utf8'), 'a short sound');
});

test('a skin finds a picture by its address too, and one that nobody has leaves an empty place to fill', async t => {
  const { assets, problems, fileOf } = await bring(
    t,
    {
      'resource/assets/lamp.png': draw(['ab']),
      'resource/assets/loose.png': draw(['ba']),
      'resource/default.res.json': list([{ name: 'lamp_png', type: 'image', url: 'assets/lamp.png' }])
    },
    { wanted: ['lamp_png', 'resource/assets/lamp.png', 'resource/assets/loose.png', 'gone_png'] }
  );
  assert.equal(assets.pictures.get('resource/assets/lamp.png').id, 'lamp_png');
  assert.deepEqual(lettersOf(fileOf('resource/assets/loose.png')), ['ba']);
  assert.deepEqual(
    assets.slots.map(slot => slot.id),
    ['lamp_png', 'loose_png', 'gone_png']
  );
  assert.deepEqual(lettersOf(fileOf('gone_png')), ['.']);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /gone_png/);
});

test('a file that no list and no code names is left behind and told, and one that code names comes along', async t => {
  const { assets, problems } = await bring(
    t,
    {
      'resource/assets/lamp.png': draw(['ab']),
      'resource/assets/named.png': draw(['ba']),
      'resource/assets/forgotten.png': draw(['cc']),
      'resource/default.res.json': list([
        { name: 'lamp_png', type: 'image', url: 'assets/lamp.png' },
        { name: 'lost_png', type: 'image', url: 'assets/lost.png' },
        { name: 'far_png', type: 'image', url: 'https://example.com/far.png' },
        { name: 'nowhere_json', type: 'json' }
      ])
    },
    { mentions: "RES.getResByUrl('resource/assets/named.png', this.onPicture, this);" }
  );
  assert.deepEqual(
    assets.slots.map(slot => slot.id),
    ['lamp_png', 'named_png']
  );
  assert.deepEqual(assets.left, ['resource/assets/forgotten.png']);
  assert.match(problems.join('\n'), /lost_png: resource\/assets\/lost\.png is not in the project/);
  assert.match(problems.join('\n'), /another server.*far_png/);
  assert.match(problems.join('\n'), /default\.res\.json gives no address for nowhere_json/);
});

test('files whose names the game puts together, or only its data writes, come along with what these name', async t => {
  const { assets } = await bring(
    t,
    {
      'resource/level/1.json': { ground: 'moss.png', rows: [[1, 2]] },
      'resource/level/2.json': { ground: 'none', rows: [[3]] },
      'resource/ground/moss.png': draw(['bb']),
      'resource/ground/sand.png': draw(['cc']),
      'resource/goods/oil.png': draw(['ab']),
      'resource/sound/ring_1.mp3': 'a bell',
      'resource/sound/ring_2.mp3': 'another',
      'resource/sound/rain.mp3': 'never heard',
      'resource/sound/.DS_Store': 'what the Finder keeps',
      'resource/config/goods.json': [{ id: 1, picture: 'goods/oil.png' }],
      'resource/default.res.json': list([{ name: 'goods_json', type: 'json', url: 'config/goods.json' }])
    },
    { mentions: "RES.getResByUrl('resource/level/' + id + '.json', open, this); play(`resource/sound/ring_${n}.mp3`);" }
  );
  assert.deepEqual(
    assets.slots.map(slot => slot.id),
    ['oil_png', '1_json', '2_json', 'ring_1_mp3', 'ring_2_mp3', 'moss_png']
  );
  // Nothing in the game leads to these.
  assert.deepEqual(assets.left, ['resource/ground/sand.png', 'resource/sound/rain.mp3']);
});

test('files of one name in several folders, and one file under two names, each have a slot of their own', async t => {
  const { out, assets } = await bring(
    t,
    {
      'resource/map/1/ground.png': draw(['ab']),
      'resource/map/2/ground.png': draw(['ba']),
      'resource/assets/lamp.png': draw(['aa']),
      'resource/skins/lamp.png': draw(['bb']),
      'resource/sound/ring.mp3': 'a bell',
      'resource/default.res.json': list([
        { name: 'lamp_png', type: 'image', url: 'assets/lamp.png' },
        { name: 'ring_mp3', type: 'sound', url: 'sound/ring.mp3' },
        { name: 'open_mp3', type: 'sound', url: 'sound/ring.mp3' }
      ])
    },
    { mentions: "'resource/map/' + id + '/ground.png'", wanted: ['resource/skins/lamp.png'] }
  );
  const content = Object.fromEntries(
    assets.slots.map(({ id, file }) => {
      const at = path.join(out, file);
      return [id, file.endsWith('.png') ? lettersOf(at)[0] : fs.readFileSync(at, 'utf8')];
    })
  );
  assert.deepEqual(content, {
    lamp_png: 'aa',
    resource_skins_lamp_png: 'bb',
    ring_mp3: 'a bell',
    open_mp3: 'a bell',
    ground_png: 'ab',
    resource_map_2_ground_png: 'ba'
  });
  assert.equal(assets.slots.length, 6);
});

test('a sheet that does not fit its picture is told with the parts that it lacks', async t => {
  const { problems } = await bring(t, {
    'resource/assets/ui.png': draw(['ab', 'ba']),
    'resource/assets/ui.json': {
      file: 'ui.png',
      frames: { dot_png: { x: 0, y: 0, w: 2, h: 2 }, lamp_png: { x: 1, y: 0, w: 4, h: 4 } }
    },
    'resource/default.res.json': list([{ name: 'ui_json', type: 'sheet', url: 'assets/ui.json' }])
  });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /ui\.json and .*ui\.png .*lamp_png/);
  assert.doesNotMatch(problems[0], /dot_png/);
});

test('fonts, films and plain data keep their pictures and numbers, by the names that the game asks for', async t => {
  const fnt =
      'info face="digits" size=8\ncommon lineHeight=8 base=8 scaleW=4 scaleH=2 pages=1\npage id=0 file="digits.png"\nchars count=1\nchar id=48 x=0 y=0 width=4 height=2 xoffset=0 yoffset=0 xadvance=4 page=0 chnl=15\n',
    film = {
      mc: { glow: { frameRate: 12, frames: [{ res: 'one', x: 0, y: 0 }] } },
      res: { one: { x: 0, y: 0, w: 2, h: 2 } }
    };
  const { assets, resources } = await bring(t, {
    'resource/font/digits.fnt': fnt,
    'resource/font/digits.png': draw(['aabb', 'aabb']),
    'resource/film/glow.json': film,
    'resource/film/glow.png': draw(['ab', 'ba']),
    'resource/config/lamps.json': [{ id: 1, name: 'Dusk' }],
    'resource/config/notes.txt': 'Open at dusk.',
    'resource/default.res.json': list([
      { name: 'digits_fnt', type: 'font', url: 'font/digits.fnt' },
      { name: 'glow_json', type: 'json', url: 'film/glow.json' },
      { name: 'glow_png', type: 'image', url: 'film/glow.png' },
      { name: 'lamps_json', type: 'json', url: 'config/lamps.json' },
      { name: 'notes_txt', type: 'text', url: 'config/notes.txt' }
    ])
  });
  const digit = { x: 0, y: 0, w: 4, h: 2, offX: 0, offY: 0, sourceW: 4, sourceH: 2 };
  assert.deepEqual(assets.fonts, {
    digits_fnt: { picture: 'digits_png', data: { file: 'digits.png', frames: { 0: digit } } }
  });
  assert.deepEqual(assets.clips, { glow_json: { picture: 'glow_png', ...film } });
  assert.deepEqual(assets.data, [
    { name: 'lamps_json', value: [{ id: 1, name: 'Dusk' }], from: 'resource/config/lamps.json' }
  ]);
  assert.deepEqual(assets.texts, { notes_txt: 'Open at dusk.' });
  assert.equal(resources.items.get('digits_fnt').holds, 'font');
});

test('a bitmap font stands as Egret 5 showed it, whatever else its file says of lines and pairs', async t => {
  const text = [
      'info face="digits" size=8',
      'common lineHeight=40 base=30 scaleW=8 scaleH=4 pages=1',
      'page id=0 file="big digits.png?v=2"',
      'chars count=3',
      'char id=-1 x=0 y=0 width=4 height=2 xoffset=0 yoffset=0 xadvance=4 page=0 chnl=15',
      'char id=49 x=0 y=0 width=4 height=2 xoffset=1.6 yoffset=3 xadvance=9 page=0 chnl=15',
      'char id=50 x=4 y=0 width=4 height=4 xoffset=0 yoffset=0 xadvance=0 page=0 chnl=15',
      'kernings count=1',
      'kerning first=49 second=50 amount=-3'
    ].join('\n'),
    frame = { x: 0, y: 0, w: 4, h: 4 };
  const { assets, problems } = await bring(t, {
    'resource/font/digits.fnt': text,
    'resource/font/big digits.png': draw(['aabbaabb', 'aabbaabb', '....aabb', '....aabb']),
    'resource/font/signs.fnt': JSON.stringify({ file: 'signs.png', frames: { '+': frame, plus: frame } }),
    'resource/font/signs.png': draw(['aaaa', 'aaaa', 'aaaa', 'aaaa']),
    'resource/default.res.json': list([
      { name: 'digits_fnt', type: 'font', url: 'font/digits.fnt' },
      { name: 'signs_fnt', type: 'font', url: 'font/signs.fnt' }
    ])
  });
  assert.deepEqual(problems, []);
  // A line is as high as its tallest character, and a character as wide as it says, or as its picture.
  assert.deepEqual(assets.fonts.digits_fnt.data.frames, {
    1: { x: 0, y: 0, w: 4, h: 2, offX: 1, offY: 3, sourceW: 9, sourceH: 5 },
    2: { x: 4, y: 0, w: 4, h: 4, offX: 0, offY: 0, sourceW: 4, sourceH: 4 }
  });
  assert.deepEqual(assets.fonts.signs_fnt.data, { file: 'signs.png', frames: { '+': frame } });
});

test('the addresses of a list are read from the folder that the game loads it with, which may lie above it', async t => {
  const { assets, resources, problems } = await bring(t, {
    'resource/assets/lamp.png': draw(['ab']),
    'resource/assets/ui.png': draw(['ba']),
    'resource/assets/ui.json': { file: 'ui.png?v=3', frames: { oil_png: { x: 0, y: 0, w: 2, h: 1 } } },
    'resource/stall/stall.res.json': list(
      [
        { name: 'lamp_png', type: 'image', url: 'assets/lamp.png?v=3' },
        { name: 'ui_json', type: 'sheet', url: 'assets/ui.json?v=3' }
      ],
      [{ name: 'preload', keys: 'lamp_png,,ghost' }]
    )
  });
  assert.deepEqual(problems, []);
  assert.deepEqual([resources.lists[0].base, assets.slots.length], ['resource', 2]);
  assert.deepEqual(resources.lists[0].groups, [{ name: 'preload', keys: ['lamp_png', 'ghost'] }]);
});

/**
 * A moth whose wing points down, with an eye at its end. The wing goes 30 to the right in half a second and back, and
 * points to the right as the moth lands. It can show another wing.
 */
const moth = (name = 'Moth') => ({
  ...{ frameRate: 24, name: 'moth', version: '5.5', compatibleVersion: '5.5' },
  armature: [
    {
      ...{ type: 'Armature', frameRate: 24, name },
      bone: [
        { name: 'root' },
        { name: 'wing', parent: 'root', transform: { x: 10, y: -20, skX: 90, skY: 90 } },
        { name: 'eye', parent: 'wing', transform: { x: 8 } }
      ],
      slot: ['root', 'wing', 'eye'].map(name => ({ name, parent: name })),
      skin: [
        {
          slot: [
            { name: 'root', display: [{ name: 'body' }] },
            { name: 'wing', display: [{ name: 'wing' }, { name: 'wing_shut' }] },
            { name: 'eye', display: [{ name: 'body' }] }
          ]
        }
      ],
      animation: [
        {
          ...{ name: 'flap', duration: 24, playTimes: 0 },
          bone: [
            {
              name: 'wing',
              translateFrame: [
                { duration: 12, tweenEasing: 0 },
                { duration: 12, tweenEasing: 0, x: 30 },
                { duration: 0 }
              ]
            }
          ]
        },
        {
          ...{ name: 'land', duration: 12, playTimes: 1 },
          bone: [
            {
              name: 'wing',
              rotateFrame: [
                { duration: 12, rotate: -90 },
                { duration: 0, rotate: -90 }
              ]
            }
          ],
          frame: [{ duration: 6 }, { duration: 6, events: [{ name: 'touch' }] }, { duration: 0 }]
        }
      ],
      defaultActions: [{ gotoAndPlay: 'flap' }]
    }
  ]
});
const wings = {
  ...{ name: 'moth', imagePath: 'moth_tex.png', width: 12, height: 4 },
  SubTexture: [
    { name: 'body', x: 0, y: 0, width: 4, height: 4 },
    { name: 'wing', x: 4, y: 0, width: 4, height: 2 },
    { name: 'wing_shut', x: 8, y: 0, width: 2, height: 4 }
  ]
};
const sheet = draw(['aaaabbbbcc..', 'aaaabbbbcc..', 'aaaa....cc..', 'aaaa....cc..']);

test('sheets that Egret 7 cannot read as they are come over looking the same, and one line tells of them all', async t => {
  // A comment stands before the pictures, as some tools leave one.
  const words = Buffer.from('Comment\0packed'),
    chunk = Buffer.alloc(words.length + 12);
  chunk.writeUInt32BE(words.length);
  chunk.write('tEXt', 4);
  words.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, 8 + words.length)), 8 + words.length);
  const told = Buffer.concat([sheet.subarray(0, 33), chunk, sheet.subarray(33)]),
    names = ['one', 'two', 'three', 'four', 'five', 'six'],
    { out, problems } = await bring(t, {
      ...Object.fromEntries(
        names.flatMap(name => [
          [`resource/${name}/moth_ske.json`, moth(name)],
          [`resource/${name}/moth_tex.json`, wings],
          [`resource/${name}/moth_tex.png`, told]
        ])
      ),
      'resource/default.res.json': list(
        names.flatMap(name => [
          { name: `${name}_ske_json`, type: 'json', url: `${name}/moth_ske.json` },
          { name: `${name}_tex_json`, type: 'json', url: `${name}/moth_tex.json` },
          { name: `${name}_tex_png`, type: 'image', url: `${name}/moth_tex.png` }
        ])
      )
    });
  assert.equal(problems.length, 1);
  assert.match(
    problems[0],
    /^6 pictures of armatures had a palette or carried other data, .* resource\/one\/moth_tex\.png, .* …$/
  );
  const made = fs.readdirSync(path.join(out, 'assets'), { recursive: true }).filter(name => name.endsWith('.png'));
  assert.equal(made.length, 6);
  for (const name of made)
    assert.deepEqual(PNG.sync.read(fs.readFileSync(path.join(out, 'assets', name))).data, PNG.sync.read(sheet).data);
});

test('an armature becomes a skeleton of Egret 7 that stands and moves where it did, with its clips and marks', async t => {
  const { out, assets, actors, problems } = await bring(t, {
    'resource/bones/moth_ske.json': moth(),
    'resource/bones/moth_tex.json': wings,
    'resource/bones/moth_tex.png': sheet,
    'resource/default.res.json': list([
      { name: 'moth_ske_json', type: 'json', url: 'bones/moth_ske.json' },
      { name: 'moth_tex_json', type: 'json', url: 'bones/moth_tex.json' },
      { name: 'moth_tex_png', type: 'image', url: 'bones/moth_tex.png' }
    ])
  });
  assert.deepEqual(problems, []);
  // The skeleton has the one slot, and its atlas goes with it.
  assert.deepEqual(
    assets.slots.map(({ id, kind }) => [id, kind]),
    [['actor-Moth', 'spine2d']]
  );
  const [{ sums, armature, resource }] = actors;
  assert.deepEqual([armature, resource], ['Moth', 'moth_ske_json']);
  assert.deepEqual(sums, {
    ...{ slot: 'actor-Moth', clips: { flap: 0, land: 1 } },
    ...{ shows: { wing: ['wing', 'wing_shut'] }, marks: { land: ['touch'] } }
  });

  const read = file => fs.readFileSync(path.join(out, 'assets', file), 'utf8'),
    document = JSON.parse(read(path.relative('assets', assets.slots[0].file))),
    atlas = path.posix.join(
      path.posix.dirname(assets.slots[0].file),
      path.posix.basename(document._wingBonesMeta.atlasUrl)
    ),
    rig = createBonesRig(document, read(path.relative('assets', atlas)));
  /** The middle of what a slot draws, with up as up. */
  const middle = (slot, options) => {
    const { positions } = rig.pose(options).draws.find(one => one.slot === slot),
      sum = first => positions.filter((_, index) => index % 2 === first).reduce((total, one) => total + one, 0);
    return [0, 1].map(first => Math.round((sum(first) / (positions.length / 2)) * 100) / 100);
  };
  assert.deepEqual(middle('root', {}), [0, 0]);
  assert.deepEqual(middle('wing', {}), [10, 20]);
  assert.deepEqual(middle('eye', {}), [10, 12]);
  assert.deepEqual(middle('eye', { animation: 'land', time: 0.25 }), [18, 20]);
  assert.deepEqual(middle('wing', { animation: 'flap', time: 0.25 }), [25, 20]);
  assert.deepEqual(middle('wing', { animation: 'flap', time: 0.5 }), [40, 20]);
  assert.deepEqual(document.animations.land.events, [{ time: 0.25, name: 'touch' }]);
});

test('a skeleton that lacks its atlas or its picture is told, and the others come over', async t => {
  const { actors, problems } = await bring(t, {
    'resource/one/moth_ske.json': moth('Lone'),
    'resource/two/moth_ske.json': moth('Blind'),
    'resource/two/moth_tex.json': wings,
    'resource/three/moth_ske.json': moth('Odd'),
    'resource/three/moth_tex.json': { ...wings, width: 24 },
    'resource/three/moth_tex.png': sheet,
    'resource/four/moth_ske.json': moth('Whole'),
    'resource/four/moth_tex.json': wings,
    'resource/four/moth_tex.png': sheet,
    'resource/default.res.json': list(
      ['one', 'two', 'three', 'four'].flatMap(folder =>
        (folder === 'one' ? ['ske'] : ['ske', 'tex']).map(kind => ({
          name: `${folder}_${kind}`,
          type: 'json',
          url: `${folder}/moth_${kind}.json`
        }))
      )
    )
  });
  assert.deepEqual(
    actors.map(one => one.armature),
    ['Whole']
  );
  assert.equal(problems.length, 3);
  for (const [index, folder] of ['one', 'two', 'three'].entries())
    assert.match(problems[index], new RegExp(`${folder}/moth`));
});

test('an atlas that does not say its size is as large as its picture', async t => {
  const { width, height, ...plain } = wings,
    { actors, problems } = await bring(t, {
      'resource/bones/moth_ske.json': moth(),
      'resource/bones/moth_tex.json': plain,
      'resource/bones/moth_tex.png': sheet,
      'resource/default.res.json': list(
        ['ske', 'tex'].map(kind => ({ name: `moth_${kind}`, type: 'json', url: `bones/moth_${kind}.json` }))
      )
    });
  assert.deepEqual([actors.length, problems], [1, []]);
});

test('atlases whose skeletons cannot be read are told, for neither they nor their pictures come along', async t => {
  const { assets, problems } = await bring(t, {
    'resource/bones/moth_ske.dbbin': 'a skeleton in the binary form',
    'resource/bones/moth_tex.json': wings,
    'resource/bones/moth_tex.png': sheet,
    'resource/default.res.json': list([
      { name: 'moth_ske', type: 'bin', url: 'bones/moth_ske.dbbin' },
      { name: 'moth_tex', type: 'json', url: 'bones/moth_tex.json' },
      { name: 'moth_png', type: 'image', url: 'bones/moth_tex.png' }
    ])
  });
  assert.deepEqual(
    assets.slots.map(slot => slot.id),
    ['moth_ske']
  );
  assert.equal(problems.length, 1);
  assert.match(problems[0], /^1 atlases .*: resource\/bones\/moth_tex\.json\./);
});

test('words that may name a picture which the game drew itself are found in code and data, and known ones are left out', () => {
  const found = namesToAsk(
    [
      "this.hat.source = 'hat_' + kind; show(\"lamp_png\"); const face = `face_shy`; say('Good evening!'); f('x');",
      '{"look":"wing_a, wing_b"}'
    ],
    name => name === 'lamp_png'
  );
  assert.deepEqual(found, ['hat_', 'face_shy', 'Good', 'evening', 'look', 'wing_a', 'wing_b']);
  assert.equal(namesToAsk([Array.from({ length: 50 }, (_, i) => `'name_${i}'`).join()], () => false, 10).length, 10);
});
