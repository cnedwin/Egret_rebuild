// SPDX-License-Identifier: Apache-2.0
// The scenes of the texture pressure page, made with public entries only. A scene is a function of its step: `pose(n)`
// puts everything where step n has it, whatever was posed before, so that two engines show the same picture at the
// same step however fast they are. `settled()` waits for the pictures that step asked for.
import { Bitmap, Mesh2D, Shape, Sprite, createSharedGeometry2D } from '@egret/engine';
import { CHURN_PICTURES, CHURN_STEPS, ICONS, MAP, PRESSURE_PICTURES } from './catalog.mjs';

const region = (x, y, width, height) => ({ x, y, width, height });

/** Objects that go round their own place, each with one cell of a sheet. */
function movers(parent, leases, count, { cell, across, size, columns, stepX, stepY, reach }) {
  const nodes = Array.from({ length: count }, (_, index) => {
    const node = new Bitmap(leases[index % leases.length]),
      at = Math.floor(index / leases.length) % (across * across);
    node.sourceRect = region((at % across) * cell, Math.floor(at / across) * cell, cell, cell);
    node.width = node.height = size;
    parent.addChild(node);
    return node;
  });
  return step => {
    for (const [index, node] of nodes.entries()) {
      const angle = step / 30 + index * 0.7;
      node.x = (index % columns) * stepX + Math.cos(angle) * reach;
      node.y = Math.floor(index / columns) * stepY + Math.sin(angle) * reach;
    }
  };
}

/** Pictures that are wanted for a while: loads those a step wants, releases the others, and counts the late ones. */
function streamed(load) {
  const held = new Map();
  let late = 0,
    loads = 0,
    failure;
  return {
    /** `wanted` and `kept` are names; a picture neither wanted nor kept is released. */
    want(wanted, kept, shown, hidden) {
      for (const [name, entry] of held)
        if (!wanted.includes(name) && !kept.includes(name)) {
          held.delete(name);
          if (entry.lease !== undefined) {
            hidden(name, entry);
            entry.lease.release();
          } else entry.dropped = true;
        }
      for (const name of wanted) {
        if (held.has(name)) continue;
        const entry = {};
        held.set(name, entry);
        loads++;
        entry.ready = load(name).then(
          lease => {
            if (entry.dropped) return lease.release();
            entry.lease = lease;
            shown(name, entry);
          },
          error => void (failure ??= error)
        );
      }
    },
    has: name => held.get(name)?.lease !== undefined,
    late: count => void (late += count),
    async settled() {
      await Promise.all([...held.values()].map(entry => entry.ready));
      if (failure !== undefined) throw failure;
    },
    counts: () => ({ loads, late, held: held.size })
  };
}

function mapScene({ stage, load }) {
  const ground = stage.addChild(new Sprite()),
    streams = streamed(load),
    zones = new Map();
  const zonesIn = (x, y, margin) => {
    const names = [];
    for (let row = 0; row < MAP.rows; row++)
      for (let column = 0; column < MAP.columns; column++)
        if (
          (column + 1) * MAP.zone > x - margin &&
          column * MAP.zone < x + 1280 + margin &&
          (row + 1) * MAP.zone > y - margin &&
          row * MAP.zone < y + 720 + margin
        )
          names.push(`ground-${column}-${row}`);
    return names;
  };
  const wide = MAP.columns * MAP.zone - 1280,
    tall = MAP.rows * MAP.zone - 720;
  const fold = (value, most) => {
    const at = value % (2 * most);
    return at > most ? 2 * most - at : at;
  };
  return {
    pose(step) {
      const x = fold(step * MAP.speed, wide),
        y = fold(step * MAP.speed * 0.45, tall),
        seen = zonesIn(x, y, 0);
      streams.want(
        zonesIn(x, y, MAP.ahead),
        zonesIn(x, y, MAP.ahead * 2),
        (name, entry) => {
          const [, column, row] = name.split('-').map(Number),
            node = new Bitmap(entry.lease);
          node.x = column * MAP.zone;
          node.y = row * MAP.zone;
          zones.set(name, ground.addChild(node));
        },
        name => {
          zones.get(name).dispose();
          zones.delete(name);
        }
      );
      streams.late(seen.filter(name => !streams.has(name)).length);
      ground.x = -x;
      ground.y = -y;
      // What lies outside the screen is not drawn, as a game with a map of zones does it.
      for (const [name, node] of zones) node.visible = seen.includes(name);
    },
    settled: streams.settled,
    counts: streams.counts
  };
}

function churnScene({ stage, load }) {
  const places = stage.addChild(new Sprite()),
    streams = streamed(load),
    nodes = new Map(),
    slots = 8;
  return {
    pose(step) {
      const newest = Math.floor(step / CHURN_STEPS) + slots - 1,
        wanted = [];
      for (let index = newest - slots + 1; index <= newest; index++) wanted.push(`churn-${index % CHURN_PICTURES}`);
      streams.want(
        wanted,
        [],
        (name, entry) => void nodes.set(name, places.addChild(new Bitmap(entry.lease))),
        name => {
          nodes.get(name).dispose();
          nodes.delete(name);
        }
      );
      streams.late(wanted.filter(name => !streams.has(name)).length);
      for (const [name, node] of nodes) {
        const place = Number(name.split('-')[1]) % slots;
        // The places do not touch, so that the order in which pictures come cannot be seen.
        node.x = 16 + (place % 4) * 312;
        node.y = 20 + Math.floor(place / 4) * 340;
        node.scaleX = node.scaleY = 0.6;
        node.alpha = 0.6 + 0.4 * Math.cos(step / 20 + place);
      }
    },
    settled: streams.settled,
    counts: streams.counts
  };
}

// A character: rigid parts, each a cell of its sheet on one bone, limbs that bend over two bones, and a cape of five
// joints. The bones are turned here and the mesh is given its corners each step, as a skeleton player gives them.
const PARTS = [
  { bone: 'chest', cell: 0, wide: 46, tall: 60, top: -56 },
  { bone: 'hip', cell: 1, wide: 40, tall: 24, top: -10 },
  { bone: 'head', cell: 2, wide: 44, tall: 44, top: -42 },
  { bone: 'weapon', cell: 3, wide: 18, tall: 90, top: -80 }
];
const LIMBS = [
  { upper: 'armLeft', lower: 'handLeft', cell: 4, wide: 16, length: 26 },
  { upper: 'armRight', lower: 'handRight', cell: 5, wide: 16, length: 26 },
  { upper: 'legLeft', lower: 'footLeft', cell: 6, wide: 18, length: 30 },
  { upper: 'legRight', lower: 'footRight', cell: 7, wide: 18, length: 30 }
];
const CAPE = { cell: 8, joints: 5, wide: 44, length: 16 };
const LIMB_ROWS = 5,
  CORNERS = PARTS.length * 4 + LIMBS.length * LIMB_ROWS * 2 + CAPE.joints * 2;

function characterMesh() {
  const positions = new Float32Array(CORNERS * 2),
    uvs = new Float32Array(CORNERS * 2),
    indices = [];
  let corner = 0;
  const strip = (cell, rows) => {
    const u = (cell % 4) / 4,
      v = Math.floor(cell / 4) / 4;
    for (let row = 0; row < rows; row++) {
      uvs.set([u, v + row / (rows - 1) / 4, u + 0.25, v + row / (rows - 1) / 4], (corner + row * 2) * 2);
      if (row > 0) {
        const at = corner + row * 2;
        indices.push(at - 2, at - 1, at, at - 1, at + 1, at);
      }
    }
    corner += rows * 2;
  };
  strip(CAPE.cell, CAPE.joints);
  for (const limb of LIMBS) strip(limb.cell, LIMB_ROWS);
  for (const part of PARTS) strip(part.cell, 2);
  return {
    positions,
    uvs,
    indices: Uint16Array.from(indices),
    lightColors: new Float32Array(CORNERS * 4).fill(1),
    darkColors: new Float32Array(CORNERS * 3)
  };
}
/** The bones of a step: for each, the place of its joint and the sine and cosine of its turn. */
function skeleton(time) {
  const bones = {};
  const bone = (name, parent, x, y, turn) => {
    const from = bones[parent] ?? { x: 0, y: 0, sin: 0, cos: 1, turn: 0 },
      total = from.turn + turn;
    bones[name] = {
      x: from.x + x * from.cos - y * from.sin,
      y: from.y + x * from.sin + y * from.cos,
      sin: Math.sin(total),
      cos: Math.cos(total),
      turn: total
    };
  };
  const swing = Math.sin(time);
  bone('hip', undefined, 0, -58 + Math.abs(swing) * 3, swing * 0.05);
  bone('chest', 'hip', 0, -8, swing * 0.12);
  bone('head', 'chest', 0, -56, -swing * 0.1);
  bone('armLeft', 'chest', -22, -48, 0.5 + swing * 0.7);
  bone('handLeft', 'armLeft', 0, 26, -0.4 - swing * 0.3);
  bone('armRight', 'chest', 22, -48, -0.9 - swing * 0.8);
  bone('handRight', 'armRight', 0, 26, -0.6 + swing * 0.4);
  bone('weapon', 'handRight', 0, 24, 2.2);
  bone('legLeft', 'hip', -10, 4, swing * 0.6);
  bone('footLeft', 'legLeft', 0, 30, 0.2 + Math.max(0, -swing) * 0.6);
  bone('legRight', 'hip', 10, 4, -swing * 0.6);
  bone('footRight', 'legRight', 0, 30, 0.2 + Math.max(0, swing) * 0.6);
  let above = 'chest';
  for (let joint = 0; joint < CAPE.joints; joint++) {
    bone(
      'cape' + joint,
      above,
      0,
      joint === 0 ? -50 : CAPE.length,
      joint === 0 ? 0.35 : Math.sin(time - joint * 0.7) * 0.18
    );
    above = 'cape' + joint;
  }
  return bones;
}
function bend(positions, bones) {
  let at = 0;
  const put = (x, y) => {
    positions[at++] = x;
    positions[at++] = y;
  };
  const on = (bone, x, y) => [bone.x + x * bone.cos - y * bone.sin, bone.y + x * bone.sin + y * bone.cos];
  for (let joint = 0; joint < CAPE.joints; joint++) {
    const bone = bones['cape' + joint],
      half = (CAPE.wide / 2) * (0.6 + joint * 0.12);
    put(...on(bone, -half, 0));
    put(...on(bone, half, 0));
  }
  for (const limb of LIMBS)
    for (let row = 0; row < LIMB_ROWS; row++) {
      // From the upper bone to the lower one: whole at the ends, shared by both near the joint.
      const down = (row / (LIMB_ROWS - 1)) * 2 * limb.length,
        share = Math.min(1, Math.max(0, down / limb.length - 0.5));
      for (const x of [-limb.wide / 2, limb.wide / 2]) {
        const [ax, ay] = on(bones[limb.upper], x, down),
          [bx, by] = on(bones[limb.lower], x, down - limb.length);
        put(ax + (bx - ax) * share, ay + (by - ay) * share);
      }
    }
  for (const part of PARTS)
    for (const y of [part.top, part.top + part.tall]) {
      put(...on(bones[part.bone], -part.wide / 2, y));
      put(...on(bones[part.bone], part.wide / 2, y));
    }
}
function battleScene({ stage, leases }, count) {
  const field = stage.addChild(new Sprite()),
    mesh = characterMesh();
  const fighters = Array.from({ length: count }, (_, index) => {
    const body = field.addChild(new Sprite()),
      node = body.addChild(new Mesh2D(leases[index % leases.length], createSharedGeometry2D(mesh))),
      bar = body.addChild(new Shape());
    bar.graphics.beginFill(0x202020).drawRect(-24, -142, 48, 6).endFill();
    bar.graphics
      .beginFill(index % 3 === 0 ? 0xe04040 : 0x40c060)
      .drawRect(-23, -141, 14 + ((index * 7) % 32), 4)
      .endFill();
    body.scaleX = index % 2 === 0 ? 1 : -1;
    return { body, node, lease: leases[index % leases.length] };
  });
  return {
    pose(step) {
      for (const [index, { body, node, lease }] of fighters.entries()) {
        bend(mesh.positions, skeleton(step / 8 + index * 1.3));
        node.setContent(lease, createSharedGeometry2D(mesh));
        body.x = 50 + (index % 12) * 107 + Math.sin(step / 40 + index) * 20;
        body.y = 150 + Math.floor(index / 12) * 135;
      }
    }
  };
}

/**
 * A small part of one picture changed on every step. `writable` gives a texture whose parts can be written, where the
 * engine has one; without it the whole picture is made anew for every change, and `counts().way` says which it was.
 */
async function patchScene({ stage, game, pixelsOf, writable }) {
  const edge = 1024,
    part = 64,
    base = await pixelsOf('fog'),
    pixels = new Uint8Array(base);
  const partOf = step => {
    const patch = new Uint8Array(part * part * 4),
      wave = step % 200;
    for (let at = 0; at < patch.length; at += 4) {
      const line = (Math.floor(at / 4 / part) + wave) & 8;
      patch[at] = line ? 250 : 30 + wave;
      patch[at + 1] = line ? 220 : 60;
      patch[at + 2] = 255 - wave;
      patch[at + 3] = 255;
    }
    const cell = (step * 37) % 256;
    return { x: (cell % 16) * part, y: Math.floor(cell / 16) * part, patch };
  };
  const paintInto = (target, { x, y, patch }) => {
    for (let row = 0; row < part; row++)
      target.set(patch.subarray(row * part * 4, (row + 1) * part * 4), ((y + row) * edge + x) * 4);
  };
  const made = await writable?.(game, edge, edge, pixels);
  let lease = made?.lease ?? (await game.textureFromPixels(edge, edge, pixels)),
    posed = -1,
    shown = -1,
    making,
    late = 0;
  const node = stage.addChild(new Bitmap(lease));
  node.scaleX = 1.25;
  node.scaleY = 720 / edge;
  const remake = async () => {
    // One picture is made at a time; a step that comes meanwhile is shown by the next one.
    while (shown !== posed) {
      const step = posed,
        next = await game.textureFromPixels(edge, edge, pixels),
        old = lease;
      node.textureLease = lease = next;
      old.release();
      shown = step;
    }
    making = undefined;
  };
  return {
    pose(step) {
      if (step < posed) {
        pixels.set(base);
        made?.write(0, 0, edge, edge, base);
        posed = -1;
      }
      while (posed < step) {
        const change = partOf(++posed);
        paintInto(pixels, change);
        made?.write(change.x, change.y, part, part, change.patch);
      }
      if (made === undefined && shown !== posed) {
        if (making !== undefined) late++;
        making ??= remake();
      }
    },
    settled: async () => making,
    counts: () => ({ way: made === undefined ? 'whole-picture' : 'part', late })
  };
}

/**
 * Four atlases that stay, and sixteen more that come one by one, are all on screen for a while, and go again: what a
 * boss with its own pictures asks of a scene that was at rest. From step 150 on, the scene is the one it began as.
 */
function pressureScene(context) {
  const { stage, load } = context,
    rest = atlases(context),
    over = stage.addChild(new Sprite()),
    streams = streamed(load),
    nodes = new Map();
  return {
    pose(step) {
      rest.pose(step);
      const most = PRESSURE_PICTURES,
        count = step >= 150 ? 0 : Math.min(most, Math.ceil(step / 5)),
        wanted = Array.from({ length: count }, (_, index) => 'swell-' + index);
      streams.want(
        wanted,
        [],
        (name, entry) => {
          const index = Number(name.split('-')[1]),
            node = new Bitmap(entry.lease);
          node.x = (index % 8) * 160;
          node.y = 200 + Math.floor(index / 8) * 170;
          node.scaleX = node.scaleY = 0.075;
          nodes.set(name, over.addChild(node));
        },
        name => {
          nodes.get(name).dispose();
          nodes.delete(name);
        }
      );
      streams.late(wanted.filter(name => !streams.has(name)).length);
    },
    settled: streams.settled,
    counts: streams.counts
  };
}

/** The effects of the library: how far around itself a filter draws, and the effects that want a second picture. */
const EFFECTS = [
  ['hit-flash', 'hitFlash'],
  ['weapon-shine', 'weaponShine'],
  ['burning', 'burning', { padding: 56 }],
  ['dissolve', 'dissolve'],
  ['water', 'water'],
  ['freeze', 'freeze'],
  ['outline', 'outline', { padding: 16 }],
  ['energy-shield', 'energyShield'],
  ['portal', 'portal', { texture: 'beyond' }],
  ['normal-light', 'normalLight', { texture: 'normals' }],
  ['wind', 'wind'],
  ['ui-shine', 'uiShine'],
  ['heat-haze', 'heatHaze']
];
/** Eight figures for each effect of the library, a column for each; the same figures without them when `on` is false. */
async function effectsScene({ game, stage, leases }, on) {
  const nodes = EFFECTS.flatMap((_, column) =>
    Array.from({ length: 8 }, (_, row) => {
      const node = new Bitmap(leases[row]);
      node.sourceRect = region((column % 4) * 256, Math.floor(column / 4) * 256, 256, 256);
      node.width = node.height = 72;
      node.x = 10 + column * 98;
      node.y = 4 + row * 88;
      return stage.addChild(node);
    })
  );
  if (on) {
    // An engine without shaders has no such entry; the page says so instead of drawing something else.
    try {
      import.meta.resolve('@egret/engine/shader2d');
    } catch {
      throw Object.assign(new Error('This engine has no 2D shaders.'), { code: 'NO_SHADERS' });
    }
    const shaders = await import('@egret/engine/shader2d');
    const { effects } = await (await fetch('/shader-effects/effects.json')).json(),
      suggested = new Map(effects.map(effect => [effect.id, effect.suggested]));
    const dresses = [];
    for (const [column, [file, name, { padding, texture } = {}]] of EFFECTS.entries()) {
      const shader = (await import(`/shader-effects/effects/${file}.mjs`))[name],
        uniforms = suggested.get(file) ?? {},
        textures = texture === undefined ? {} : { textures: { [texture]: leases[(column + 1) % leases.length] } };
      const dress =
        padding === undefined
          ? shaders.createShaderMaterial2D(game.scope, { shader, uniforms, ...textures })
          : shaders.createShaderFilter2D(game.scope, { shader, padding, uniforms });
      dresses.push(dress);
      for (const node of nodes.slice(column * 8, column * 8 + 8))
        if (padding === undefined) node.material = dress;
        else node.filters = [dress];
    }
    // As a game does behind its loading screen, so that no figure is seen without its effect.
    const prepared = await shaders.prepareShaders2D(game, dresses);
    for (const shader of prepared)
      if (shader.state !== 'ready') throw new Error('Shader preparation failed: ' + shader.name);
  }
  return still(step => {
    for (const [index, node] of nodes.entries())
      node.x = 10 + Math.floor(index / 8) * 98 + Math.sin(step / 20 + index) * 4;
  });
}

const still = pose => ({ pose });
const atlases = ({ stage, leases }) =>
  still(movers(stage, leases, 128, { cell: 256, across: 8, size: 96, columns: 16, stepX: 79, stepY: 88, reach: 6 }));
const crowd = ({ stage, leases }) =>
  still(movers(stage, leases, 200, { cell: 256, across: 4, size: 72, columns: 20, stepX: 62, stepY: 68, reach: 8 }));

/** What makes each scene. `leases` are the scene's pictures, in the order the catalog names them. */
export const MAKERS = {
  'one-pixel-each': ({ stage, leases }) => {
    for (const [index, lease] of leases.entries()) {
      const node = new Bitmap(lease);
      // The middle of a figure, which is opaque.
      if (lease.value.width > 1) node.sourceRect = region(128, 128, 1, 1);
      node.width = node.height = 8;
      node.x = 4 + index * 11;
      node.y = 20;
      stage.addChild(node);
    }
    return still(() => {});
  },
  'atlas-4': atlases,
  'atlas-8': atlases,
  'atlas-16': atlases,
  'icons-atlas': ({ stage, leases }) =>
    still(
      movers(stage, leases, ICONS, { cell: 48, across: 20, size: 28, columns: 40, stepX: 31, stepY: 23, reach: 2 })
    ),
  'icons-loose': ({ stage, leases }) => {
    const nodes = leases.map(lease => stage.addChild(new Bitmap(lease)));
    for (const node of nodes) node.width = node.height = 28;
    return still(step => {
      for (const [index, node] of nodes.entries()) {
        const angle = step / 30 + index * 0.7;
        node.x = (index % 40) * 31 + Math.cos(angle) * 2;
        node.y = Math.floor(index / 40) * 23 + Math.sin(angle) * 2;
      }
    });
  },
  battle: context => battleScene(context, 60),
  map: mapScene,
  churn: churnScene,
  reuse: ({ stage, leases }) =>
    still(movers(stage, leases, 3000, { cell: 256, across: 4, size: 26, columns: 75, stepX: 17, stepY: 17, reach: 5 })),
  'view-whole': ({ stage, leases }) => {
    const node = stage.addChild(new Bitmap(leases[0]));
    node.scaleX = node.scaleY = 0.5;
    return still(step => {
      node.x = -((step * 3) % 768);
      node.y = -216 + Math.round(Math.sin(step / 40) * 100);
    });
  },
  'view-pieces': ({ stage, leases }) => {
    const back = stage.addChild(new Sprite()),
      layers = [];
    for (const [index, lease] of leases.entries()) {
      const node = new Bitmap(lease);
      if (index < 4) {
        node.x = (index % 2) * 1024;
        node.y = Math.floor(index / 2) * 576;
        node.scaleX = node.scaleY = 0.5;
        back.addChild(node);
      } else layers.push(stage.addChild(node));
    }
    return still(step => {
      back.x = -((step * 3) % 768);
      back.y = -216 + Math.round(Math.sin(step / 40) * 100);
      for (const [index, node] of layers.entries()) {
        node.x = -((step * (5 + index * 4)) % 768);
        node.y = -200 + index * 60;
      }
    });
  },
  patch: patchScene,
  ktx2: ({ stage, leases }) =>
    still(
      movers(stage, leases, 64, { cell: 256, across: 4, size: 140, columns: 10, stepX: 126, stepY: 100, reach: 8 })
    ),
  long: context => {
    const parts = [mapScene(context), churnScene(context), battleScene(context, 30)];
    return {
      pose: step => parts.forEach(part => part.pose(step)),
      settled: async () => void (await Promise.all(parts.map(part => part.settled?.()))),
      counts: () => ({ map: parts[0].counts(), churn: parts[1].counts() })
    };
  },
  lost: crowd,
  pressure: pressureScene,
  'effects-off': context => effectsScene(context, false),
  effects: context => effectsScene(context, true),
  hidden: crowd
};
