// SPDX-License-Identifier: Apache-2.0
// One small scene for each effect, 320 by 240, built from pictures the repository already has and drawn through the
// public SDK. `on(false)` takes the shader away, `at(seconds)` sets what the game would tween; nothing here draws an
// effect by other means, so what differs between on and off is what the shader does.
import { Bitmap, NineSliceBitmap, Sprite } from '@egret/engine';
import { createShaderFilter2D, createShaderMaterial2D } from '@egret/engine/shader2d';
import { burning } from './effects/burning.mjs';
import { dissolve } from './effects/dissolve.mjs';
import { energyShield } from './effects/energy-shield.mjs';
import { freeze } from './effects/freeze.mjs';
import { heatHaze } from './effects/heat-haze.mjs';
import { hitFlash } from './effects/hit-flash.mjs';
import { normalLight } from './effects/normal-light.mjs';
import { outline } from './effects/outline.mjs';
import { portal } from './effects/portal.mjs';
import { uiShine } from './effects/ui-shine.mjs';
import { water } from './effects/water.mjs';
import { weaponShine } from './effects/weapon-shine.mjs';
import { wind } from './effects/wind.mjs';
import { normalsOf, paintReeds } from './pictures.mjs';

export const WIDTH = 320,
  HEIGHT = 240;
/** Pictures of games in this repository, drawn for them; see README.md. */
export const PICTURES = {
  arrival: 'five-lanterns/assets/bg-arrival.jpg',
  furnace: 'five-lanterns/assets/bg-furnace.jpg',
  skyline: 'lantern-bay-market/assets/bay-skyline.png',
  alley: 'thousand-doors/assets/bg-alley.jpg',
  workshop: 'thousand-doors/assets/bg-workshop.jpg',
  dawn: 'thousand-doors/assets/dawn-gates.jpg',
  eave: 'stitch-of-light/assets/place-eave.jpg',
  snow: 'lamplit-verse/assets/view-bamboo.jpg',
  shore: 'lamplit-verse/assets/view-reed.jpg',
  lake: 'echoes-beneath-ice/assets/fallen-water.jpg',
  keeper: 'fogharbor-lamplighter/assets/hero-cen.png',
  sailor: 'fogharbor-lamplighter/assets/hero-lu.png',
  crab: 'fogharbor-lamplighter/assets/foe-crab.png',
  knife: 'fogharbor-lamplighter/assets/gear-knife.png',
  fish: 'fogharbor-lamplighter/assets/foe-fish.png',
  needle: 'thousand-doors/assets/evo-needle.png',
  straw: 'stitch-of-light/assets/foe-tassel.png',
  drummer: 'stitch-of-light/assets/boss-drum.png',
  weaver: 'stitch-of-light/assets/hero-needle.png',
  smith: 'stitch-of-light/assets/hero-anvil.png',
  oil: 'stitch-of-light/assets/oil-lamp.png',
  herald: 'thousand-doors/assets/hero-bang.png',
  lantern: 'lantern-bay-market/assets/pier-lamp-lit.png',
  chime: 'lantern-bay-market/assets/decor-shell.png',
  gift: 'lantern-bay-market/assets/ui-gift.png',
  plate: 'cloudlight-watch/assets/card-back.png',
  doors: 'thousand-doors/assets/craft-door.png'
};

const { sin, max, min, PI } = Math;
/** 0 to 1 while `time` goes from `from` to `to`, held outside. */
const between = (time, from, to) => min(max((time - from) / (to - from), 0), 1);

/** What scenes are built with. Pictures are loaded once, whichever scenes ask for them. */
export function createKit(game, base) {
  const { scope } = game,
    loaded = new Map(),
    decoded = new Map();
  const load = name => {
    if (!loaded.has(name)) loaded.set(name, game.loadTexture(base + PICTURES[name]));
    return loaded.get(name);
  };
  const image = name => {
    if (!decoded.has(name))
      decoded.set(
        name,
        fetch(base + PICTURES[name])
          .then(response => response.blob())
          .then(blob => createImageBitmap(blob))
      );
    return decoded.get(name);
  };
  let white;
  const kit = {
    game,
    scope,
    load,
    image,
    /**
     * A white rectangle for shaders that paint everything themselves. The small white picture is stretched inside a
     * holder of its own: a material on the holder counts `localPosition` in the scene's units, not in those of the picture.
     */
    plane: async (parent, x, y, width, height) => {
      white ??= game.textureFromPixels(4, 4, new Uint8Array(64).fill(255));
      const node = scope.use(new Bitmap(await white));
      Object.assign(node, { scaleX: width / 4, scaleY: height / 4 });
      const holder = scope.use(new Sprite());
      Object.assign(holder, { x, y });
      holder.addChild(node);
      parent.addChild(holder);
      return holder;
    },
    /** A picture with its middle at (x, y) and the given height; `foot` puts its bottom edge there instead. */
    picture: async (parent, name, x, y, height, { foot = false, flip = false, turn = 0 } = {}) => {
      const node = scope.use(new Bitmap(await load(name))),
        scale = height / node.naturalHeight;
      node.anchorOffsetX = node.naturalWidth / 2;
      node.anchorOffsetY = foot ? node.naturalHeight : node.naturalHeight / 2;
      Object.assign(node, { x, y, scaleX: flip ? -scale : scale, scaleY: scale, rotation: turn });
      parent.addChild(node);
      return node;
    },
    /** A backdrop that fills the scene; (u, v) is the point of the picture in the middle, `zoom` 1 just covers. */
    backdrop: async (parent, name, { u = 0.5, v = 0.5, zoom = 1, dim = 1 } = {}) => {
      const node = scope.use(new Bitmap(await load(name))),
        scale = zoom * max(WIDTH / node.naturalWidth, HEIGHT / node.naturalHeight),
        place = (at, whole, room) => min(max(room / 2 - at * whole, room - whole), 0);
      node.scaleX = node.scaleY = scale;
      node.x = place(u, node.naturalWidth * scale, WIDTH);
      node.y = place(v, node.naturalHeight * scale, HEIGHT);
      node.name = 'backdrop';
      parent.addChild(node);
      if (dim < 1) {
        const shade = await kit.plane(parent, 0, 0, WIDTH, HEIGHT);
        shade.name = 'backdrop';
        shade.renderEffect = { colorMatrix: [0, 0, 0, 0, 8, 0, 0, 0, 0, 12, 0, 0, 0, 0, 26, 0, 0, 0, 1 - dim, 0] };
      }
      return node;
    },
    /** A soft oval on the ground under a figure. */
    shadow: (parent, x, y, width) => {
      const node = scope.use(new Sprite());
      for (const [size, alpha] of [
        [1, 0.16],
        [0.8, 0.18],
        [0.55, 0.2]
      ]) {
        node.graphics.beginFill(0x05070c, alpha);
        node.graphics.drawEllipse(-(width * size) / 2, -(width * size) / 8, width * size, (width * size) / 4);
        node.graphics.endFill();
      }
      Object.assign(node, { x, y });
      node.name = 'backdrop';
      parent.addChild(node);
      return node;
    },
    material: (shader, uniforms = {}, textures) =>
      createShaderMaterial2D(scope, { shader, uniforms, ...(textures && { textures }) }),
    filter: (shader, padding, uniforms = {}) => createShaderFilter2D(scope, { shader, padding, uniforms })
  };
  return kit;
}

/** Puts a material on nodes and takes it away again. */
const worn = (use, ...nodes) => ({
  use,
  on(yes) {
    for (const node of nodes) node.material = yes ? use : null;
  }
});
/** The same for a filter. */
const filtered = (use, node) => ({
  use,
  on(yes) {
    node.filters = yes ? [use] : null;
  }
});

/**
 * Each scene: `build(kit, cell)` gives `use`, the material or filter, `on(yes)`, and `at(seconds)` for what is tweened.
 * `area` is where the effect may draw; outside it nothing may change. `around` of a filter says how far from the object
 * it may draw: up, to a side and down. `corners` says that the corners of `area` stay as they were. `moments` are the three times verify.mjs draws.
 */
export const SCENES = {
  'hit-flash': {
    area: [130, 20, 190, 215],
    moments: [0.42, 0.52, 0.66],
    async build(kit, cell) {
      await kit.backdrop(cell, 'lake', { v: 0.4, dim: 0.7 });
      kit.shadow(cell, 92, 214, 100);
      kit.shadow(cell, 226, 214, 110);
      const hero = await kit.picture(cell, 'keeper', 92, 214, 168, { foot: true }),
        enemy = await kit.picture(cell, 'crab', 226, 216, 112, { foot: true, flip: true });
      const use = kit.material(hitFlash);
      return {
        ...worn(use, enemy),
        subject: enemy,
        at(time) {
          const since = time % 1.4,
            blow = since < 0.4 ? 0 : 1 - between(since, 0.4, 0.75);
          hero.x = 92 + 34 * sin(PI * between(since, 0.2, 0.7)) ** 2;
          enemy.x = 226 + 9 * blow * sin(since * 70);
          enemy.setShaderParameter('amount', blow > 0 ? min(1, 1.4 * blow) : 0);
        }
      };
    }
  },
  'weapon-shine': {
    area: [20, 10, 285, 220],
    moments: [0.55, 0.9, 1.2],
    async build(kit, cell) {
      await kit.backdrop(cell, 'workshop', { v: 0.55, zoom: 1.2, dim: 0.42 });
      const use = kit.material(weaponShine),
        blade = await kit.picture(cell, 'needle', 116, 120, 214, { turn: 24 }),
        knife = await kit.picture(cell, 'knife', 238, 122, 128);
      knife.setShaderParameter('tone', 0xffd98a);
      knife.setShaderParameter('angle', -0.8);
      knife.setShaderParameter('period', 2.3);
      return { ...worn(use, blade, knife), subject: blade };
    }
  },
  burning: {
    area: [18, 0, 284, 240],
    // Charred paint is dark on purpose, so the search for dark edges is done without it.
    bare: { char: 0 },
    around: { up: 54, side: 14, down: 8 },
    moments: [0.8, 1.35, 2.1],
    async build(kit, cell) {
      await kit.backdrop(cell, 'alley', { v: 0.75, dim: 0.45 });
      kit.shadow(cell, 160, 226, 150);
      const straw = await kit.picture(cell, 'straw', 160, 230, 150, { foot: true }),
        // The filter works in the units of the node that has it: this one keeps them equal to the scene's.
        holder = kit.scope.use(new Sprite());
      cell.addChild(holder);
      holder.addChild(straw);
      return { ...filtered(kit.filter(burning, 56), holder), subject: holder };
    }
  },
  dissolve: {
    area: [70, 10, 180, 220],
    moments: [0.9, 1.4, 1.9],
    async build(kit, cell) {
      await kit.backdrop(cell, 'eave', { v: 0.6, dim: 0.6 });
      kit.shadow(cell, 160, 222, 130);
      const boss = await kit.picture(cell, 'drummer', 160, 226, 206, { foot: true });
      return {
        ...worn(kit.material(dissolve, { grain: 34 }), boss),
        subject: boss,
        at: time => boss.setShaderParameter('progress', between(time % 3.2, 0.3, 2.5))
      };
    }
  },
  water: {
    area: [0, 128, 320, 112],
    moments: [0.7, 1.3, 2],
    async build(kit, cell) {
      // Below the shore line lies the bed of the pond with fish over it, and the water covers both.
      await kit.backdrop(cell, 'skyline', { u: 0.42, v: 0.25, zoom: 1.35 });
      const bed = await kit.plane(cell, 0, 130, WIDTH, 110);
      bed.renderEffect = { colorMatrix: [0, 0, 0, 0, 30, 0, 0, 0, 0, 78, 0, 0, 0, 0, 84, 0, 0, 0, 1, 0] };
      const fish = await kit.picture(cell, 'fish', 90, 205, 48),
        second = await kit.picture(cell, 'fish', 236, 186, 34, { flip: true }),
        lamp = await kit.picture(cell, 'lantern', 62, 66, 96),
        hero = await kit.picture(cell, 'keeper', 214, 133, 108, { foot: true });
      const surface = await kit.plane(cell, 0, 130, WIDTH, 110),
        use = kit.material(water, { drop: [0.32, 0.55] });
      return {
        ...worn(use, surface),
        subject: hero,
        on(yes) {
          surface.material = yes ? use : null;
          surface.visible = yes;
        },
        at(time) {
          fish.x = 90 + 22 * sin(time * 0.8);
          second.x = 236 - 26 * sin(time * 0.6);
          lamp.rotation = 5 * sin(time * 1.5);
          surface.setShaderParameter('ring', (time % 2.2) / 2.2);
        }
      };
    }
  },
  freeze: {
    area: [70, 10, 190, 220],
    moments: [0.8, 1.3, 2.6],
    async build(kit, cell) {
      await kit.backdrop(cell, 'snow', { v: 0.8, dim: 0.75 });
      kit.shadow(cell, 160, 220, 120);
      const herald = await kit.picture(cell, 'herald', 162, 224, 204, { foot: true });
      return {
        ...worn(kit.material(freeze, { grain: 40 }), herald),
        subject: herald,
        at(time) {
          herald.setShaderParameter('amount', between(time % 4, 0.3, 1.9));
          herald.rotation = 1.6 * sin(min(time % 4, 0.9) * 9);
        }
      };
    }
  },
  outline: {
    area: [50, 0, 220, 240],
    around: { up: 14, side: 14, down: 14 },
    moments: [0.4, 0.9, 1.5],
    async build(kit, cell) {
      await kit.backdrop(cell, 'alley', { v: 0.4, dim: 0.6 });
      kit.shadow(cell, 160, 222, 110);
      const holder = kit.scope.use(new Sprite());
      cell.addChild(holder);
      await kit.picture(holder, 'weaver', 160, 222, 196, { foot: true });
      return { ...filtered(kit.filter(outline, 16), holder), subject: holder };
    }
  },
  'energy-shield': {
    area: [50, 6, 220, 228],
    corners: true,
    moments: [0.55, 0.8, 1.1],
    async build(kit, cell) {
      await kit.backdrop(cell, 'eave', { u: 0.2, v: 0.5, dim: 0.55 });
      kit.shadow(cell, 160, 212, 130);
      await kit.picture(cell, 'smith', 160, 212, 170, { foot: true });
      const ball = await kit.plane(cell, 52, 8, 216, 216),
        use = kit.material(energyShield, { hit: [0.12, 0.42] });
      return {
        ...worn(use, ball),
        on(yes) {
          ball.material = yes ? use : null;
          ball.visible = yes;
        },
        subject: ball,
        paints: true,
        at: time => ball.setShaderParameter('impact', between(time % 2.4, 0.4, 1.5))
      };
    }
  },
  portal: {
    area: [96, 0, 224, 240],
    corners: true,
    moments: [0.8, 1.4, 2.2],
    async build(kit, cell) {
      await kit.backdrop(cell, 'workshop', { v: 0.6, zoom: 1.1, dim: 0.45 });
      const gate = await kit.plane(cell, 104, 4, 212, 232),
        use = kit.material(portal, {}, { beyond: await kit.load('dawn') });
      kit.shadow(cell, 78, 222, 90);
      await kit.picture(cell, 'keeper', 78, 226, 160, { foot: true });
      return {
        ...worn(use, gate),
        on(yes) {
          gate.material = yes ? use : null;
          gate.visible = yes;
        },
        subject: gate,
        paints: true,
        at: time => gate.setShaderParameter('open', 1 - (1 - between(time % 6, 0.1, 1.1)) ** 3)
      };
    }
  },
  'normal-light': {
    area: [0, 0, 320, 240],
    moments: [0.4, 1.4, 2.6],
    async build(kit, cell) {
      const wall = await kit.backdrop(cell, 'eave', { u: 0.75, v: 0.6, zoom: 1.25 }),
        boss = await kit.picture(cell, 'drummer', 160, 236, 226, { foot: true }),
        lamp = await kit.picture(cell, 'oil', 60, 60, 62);
      const relief = async name => {
        const { width, height, pixels } = normalsOf(await kit.image(name));
        return kit.game.textureFromPixels(width, height, pixels);
      };
      const near = kit.material(normalLight, {}, { normals: await relief('drummer') }),
        behind = kit.material(normalLight, { shine: 0.1, power: 1.6 }, { normals: await relief('eave') });
      return {
        use: near,
        more: [behind],
        on(yes) {
          boss.material = yes ? near : null;
          wall.material = yes ? behind : null;
        },
        subject: boss,
        at(time, place) {
          lamp.x = place?.x ?? 160 + 118 * sin(time * 0.9 - 1);
          lamp.y = place?.y ?? 66 + 26 * sin(time * 1.7);
          for (const node of [boss, wall]) {
            // The lamp in the units of the lit node; its distances shrink with the node's scale.
            const at = node.globalToLocal(...Object.values(lamp.localToGlobal(lamp.naturalWidth / 2, 215))),
              scale = 1 / Math.abs(node.scaleX);
            node.setShaderParameter('lamp', [at.x, at.y]);
            node.setShaderParameter('height', 46 * scale);
            node.setShaderParameter('radius', 290 * scale);
          }
        }
      };
    }
  },
  wind: {
    area: [0, 20, 320, 220],
    moments: [0.5, 1.4, 2.7],
    async build(kit, cell) {
      await kit.backdrop(cell, 'shore', { v: 0.3 });
      const plants = kit.scope.use(new Sprite()),
        tufts = await Promise.all([11, 29, 47, 83].map(seed => kit.game.textureFromCanvas(paintReeds(seed))));
      for (const [index, [x, y, scale]] of [
        [22, 246, 0.86],
        [92, 244, 0.76],
        [168, 246, 0.8],
        [240, 244, 0.76],
        [304, 246, 0.88],
        [58, 258, 1],
        [270, 260, 1.05],
        [140, 262, 0.95],
        [205, 262, 0.9],
        [2, 262, 0.95],
        [324, 262, 0.92]
      ].entries()) {
        const node = kit.scope.use(new Bitmap(tufts[index % 4]));
        Object.assign(node, { anchorOffsetX: 75, anchorOffsetY: 200, x, y, scaleX: scale, scaleY: scale });
        if (index % 3 === 1) node.scaleX = -scale;
        node.setShaderParameter('phase', (index * 1.7) % 6.28);
        plants.addChild(node);
      }
      cell.addChild(plants);
      return { ...worn(kit.material(wind), plants), subject: plants };
    }
  },
  'ui-shine': {
    area: [14, 14, 292, 212],
    moments: [0.35, 0.6, 0.9],
    async build(kit, cell) {
      await kit.backdrop(cell, 'arrival', { dim: 0.55 });
      const use = kit.material(uiShine),
        nodes = [];
      const plate = await kit.load('plate');
      const control = async (x, y, width, height, fill) => {
        const node = kit.scope.use(new Sprite());
        Object.assign(node, { x, y });
        // Drawn at half its size, so its metal corners are 20 units and not 40.
        const frame = kit.scope.use(
          new NineSliceBitmap(plate, {
            insets: { left: 42, top: 42, right: 42, bottom: 42 },
            width: width * 2,
            height: height * 2
          })
        );
        frame.scaleX = frame.scaleY = 0.5;
        node.addChild(frame);
        await fill(node);
        node.setShaderParameter('size', [width, height]);
        cell.addChild(node);
        nodes.push(node);
        return node;
      };
      const words = async (parent, text, x, y, size, color) => {
        const label = await kit.game.createLabel({ text, fontSize: size, fontWeight: 700, color });
        await label.ready;
        Object.assign(label.display, { x: x - label.display.width / 2, y: y - label.display.height / 2 });
        parent.addChild(label.display);
      };
      const card = (x, picture, text) =>
        control(x, 20, 126, 124, async node => {
          await kit.picture(node, picture, 63, 50, 70);
          await words(node, text, 63, 98, 13, 0xffe2a0);
        });
      await card(28, 'gift', 'Daily gift');
      await card(166, 'doors', 'New chapter');
      const button = await control(50, 160, 220, 60, node => words(node, 'START VOYAGE', 110, 30, 21, 0xffedbf));
      return { ...worn(use, ...nodes), subject: button };
    }
  },
  'heat-haze': {
    area: [30, 6, 260, 190],
    corners: true,
    moments: [0.5, 1.1, 1.8],
    async build(kit, cell) {
      await kit.backdrop(cell, 'furnace', { u: 0.5, v: 0.5, zoom: 1.05 });
      const lamp = await kit.picture(cell, 'oil', 160, 150, 170),
        air = await kit.plane(cell, 34, 8, 252, 186),
        use = kit.material(heatHaze);
      return {
        ...worn(use, air),
        on(yes) {
          air.material = yes ? use : null;
          air.visible = yes;
        },
        subject: lamp
      };
    }
  }
};
