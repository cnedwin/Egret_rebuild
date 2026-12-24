// SPDX-License-Identifier: Apache-2.0
// The scenes of the texture pressure page, as the page and the measuring script both read them. The canvas, the
// pictures and the steps of a scene are fixed here: a scene that an engine refuses is reported as refused, never
// made smaller for it.
const list = (count, name) => Array.from({ length: count }, (_, index) => name + '-' + index);

/** Steps between two changes of a picture in the scenes that load and release pictures all the time. */
export const CHURN_STEPS = 6;
export const CHURN_PICTURES = 24;
export const MAP = Object.freeze({ columns: 6, rows: 4, zone: 1024, ahead: 256, speed: 20 });
export const ICONS = 1200;
export const PRESSURE_PICTURES = 16;

const scene = (name, zh, en, pictures, more = {}) =>
  Object.freeze({ name, zh, en, pictures, width: 1280, height: 720, shots: [0, 45, 120], ...more });

/** `level` is the order in which a load grows: when memory runs short, the later levels are left out. */
export const SCENES = Object.freeze([
  scene(
    'one-pixel-each',
    '四张 2048² 各取一像素，再加一张 1×1',
    'One texel of four 2048² atlases, and a 1×1',
    [...list(4, 'atlas'), 'dot'],
    {
      width: 64,
      height: 48,
      shots: [0]
    }
  ),
  scene('atlas-4', '4 张 2048² 图集同屏', '4 atlases of 2048² at once', list(4, 'atlas')),
  scene('atlas-8', '8 张 2048² 图集同屏', '8 atlases of 2048² at once', list(8, 'atlas'), { level: 1 }),
  scene('atlas-16', '16 张 2048² 图集同屏', '16 atlases of 2048² at once', list(16, 'atlas'), { level: 2 }),
  scene('icons-atlas', '1,200 个图标，来自 3 张图集', '1,200 icons from 3 sheets', list(3, 'icons')),
  scene('icons-loose', '1,200 个图标，各是一张小图', '1,200 icons, each a picture', list(ICONS, 'icon')),
  scene('battle', '60 个骨骼角色的战斗', 'A battle of 60 characters with bones', list(8, 'skin')),
  scene('map', '大地图分区加载', 'A large map loaded by zones', [], {
    streams: Array.from(
      { length: MAP.columns * MAP.rows },
      (_, at) => `ground-${at % MAP.columns}-${Math.floor(at / MAP.columns)}`
    )
  }),
  scene('churn', '反复加载和释放', 'Pictures loaded and released all the time', [], {
    streams: list(CHURN_PICTURES, 'churn')
  }),
  scene('reuse', '4 张图被 3,000 个对象引用', '4 pictures drawn by 3,000 objects', list(4, 'skin')),
  scene('view-whole', '高分辨率背景，一整张 4096×2304', 'A background of 4096×2304 in one picture', ['view'], {
    shots: [0, 120]
  }),
  scene('view-pieces', '高分辨率背景，切成 4 块再加 2 层', 'The same background in 4 pieces, with 2 layers', [
    'view-0-0',
    'view-1-0',
    'view-0-1',
    'view-1-1',
    'layer-0',
    'layer-1'
  ]),
  scene('patch', '局部更新：1024² 里每帧改 64×64', 'A 64×64 part of a 1024² picture changed each frame', [], {
    streams: ['fog']
  }),
  scene(
    'ktx2',
    '压缩纹理（KTX2），4 张 1024²',
    'Compressed pages (KTX2), 4 of 1024²',
    list(4, 'page').map(name => name + '.ktx2')
  ),
  scene('long', '长时间：地图、战斗、加载释放一起跑', 'Long run: map, battle and churn together', list(4, 'skin'), {
    streams: [
      ...Array.from(
        { length: MAP.columns * MAP.rows },
        (_, at) => `ground-${at % MAP.columns}-${Math.floor(at / MAP.columns)}`
      ),
      ...list(CHURN_PICTURES, 'churn')
    ],
    long: true
  }),
  scene('lost', '丢失设备再恢复', 'The device lost and given back', list(4, 'skin'), { event: 'lost', shots: [0, 45] }),
  scene(
    'pressure',
    '资源压力恢复：从 4 张图集涨到 20 张再退回',
    'Memory pressure: 4 atlases, 20, and 4 again',
    list(4, 'atlas'),
    {
      streams: list(PRESSURE_PICTURES, 'swell'),
      event: 'pressure',
      shots: [0, 45, 180],
      level: 2
    }
  ),
  scene('effects-off', '104 个角色，不加着色器', '104 figures without shaders', list(8, 'skin'), {
    shots: [0, 45],
    effects: true
  }),
  scene(
    'effects',
    '同样的 104 个角色，加 13 种着色器效果',
    'The same 104 figures with 13 shader effects',
    list(8, 'skin'),
    {
      shots: [0, 45],
      effects: true,
      timed: true
    }
  ),
  scene('hidden', '切到后台再回来', 'The page hidden and shown again', list(4, 'skin'), {
    event: 'hidden',
    shots: [0, 45]
  })
]);
export const sceneOf = name => SCENES.find(entry => entry.name === name);
