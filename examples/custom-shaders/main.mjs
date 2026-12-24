// SPDX-License-Identifier: Apache-2.0
// One case of custom 2D shaders in each cell of 64 by 64, on the backend the address names: index.html?backend=webgpu.
// Every case says which color a pixel has by plain arithmetic, so verify.mjs compares what was drawn with numbers that
// no shader produced. A person sees the cells.
import { Bitmap, Sprite } from '@egret/engine';
import {
  createShader2D,
  createShaderFilter2D,
  createShaderMaterial2D,
  CustomFilter,
  prepareShaders2D
} from '@egret/engine/shader2d';
import { createBrowserGame } from '@egret/engine/web/game';
import { addDrawingCases } from './drawing-cases.mjs';

const CELL = 64,
  COLUMNS = 4,
  ROWS = 8;
const canvas = document.querySelector('canvas'),
  warnings = [],
  errors = [];
const game = await createBrowserGame({
  canvas,
  width: CELL * COLUMNS,
  height: CELL * ROWS,
  backend: new URLSearchParams(location.search).get('backend') === 'webgpu' ? 'webgpu' : 'webgl2',
  // Colors mix as the values on screen, so a half of white over black is 128.
  blendSpace: 'srgb',
  effects: true,
  pixelRatio: 1,
  onWarning: warning => warnings.push(`${warning.code} ${warning.message}`),
  onError: error => errors.push(String(error))
});
const { scope } = game;

/** A picture whose pixels are `paint(x, y)`: red, green, blue and alpha, 0 to 255. */
function picture(width, height, paint) {
  const bytes = new Uint8Array(4 * width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) bytes.set(paint(x, y), 4 * (width * y + x));
  return game.textureFromPixels(width, height, bytes);
}
const white = await picture(32, 32, () => [255, 255, 255, 255]),
  halves = await picture(32, 32, x => (x < 16 ? [255, 0, 0, 255] : [0, 255, 0, 255])),
  quarters = await picture(2, 2, (x, y) => [255 * x, 255 * y, 128, 255]),
  numbers = await picture(2, 2, (x, y) => [40 + 60 * x, 90 + 100 * y, 200, 255]);

const cases = [];
let clock = 0;
/** Adds a cell: `build(cell)` puts nodes into it, `expected(x, y, read)` is the color at a pixel of it. */
function cell(name, expected, build) {
  const index = cases.length,
    node = scope.use(new Sprite());
  node.x = CELL * (index % COLUMNS);
  node.y = CELL * Math.floor(index / COLUMNS);
  game.stage.addChild(node);
  const uses = build(node) ?? [];
  cases.push({ name, expected, node, uses: Array.isArray(uses) ? uses : [uses] });
}
function bitmap(parent, lease, x, y, scale = 1) {
  const node = scope.use(new Bitmap(lease));
  node.x = x;
  node.y = y;
  node.scaleX = node.scaleY = scale;
  parent.addChild(node);
  return node;
}
const BLACK = [0, 0, 0];
/** `color` inside the square from 16 to 48 of a cell, black around it. */
const middle = color => (x, y) => (x >= 16 && x < 48 && y >= 16 && y < 48 ? color(x - 16, y - 16) : BLACK);

const tint = createShader2D({
  name: 'tint',
  uniforms: { amount: { type: 'float', value: 0.5 }, tone: { type: 'color', value: 0xff0000 } },
  fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return vec4(mix(color.rgb, tone, amount), color.a); }'
});
cell(
  'tint',
  middle(() => [255, 127.5, 127.5]),
  parent => {
    const node = bitmap(parent, white, 16, 16);
    return (node.material = createShaderMaterial2D(scope, { shader: tint }));
  }
);
cell(
  'a value of each object',
  (x, y) => (y < 32 ? [255, 255 * (1 - (x < 32 ? 0.25 : 0.75)), 255 * (1 - (x < 32 ? 0.25 : 0.75))] : BLACK),
  parent => {
    parent.material = createShaderMaterial2D(scope, { shader: tint });
    bitmap(parent, white, 0, 0).setShaderParameter('amount', 0.25);
    bitmap(parent, white, 32, 0).setShaderParameter('amount', 0.75);
    return parent.material;
  }
);
cell(
  'alpha',
  middle(() => [63.75, 63.75, 63.75]),
  parent => {
    const node = bitmap(parent, white, 16, 16);
    node.alpha = 0.5;
    return (node.material = createShaderMaterial2D(scope, {
      shader: createShader2D({
        name: 'fade',
        fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return vec4(color.rgb, color.a * 0.5); }'
      })
    }));
  }
);
cell(
  'an extra picture',
  middle((x, y) => [x < 16 ? 0 : 255, y < 16 ? 0 : 255, 128]),
  parent => {
    const node = bitmap(parent, white, 16, 16);
    return (node.material = createShaderMaterial2D(scope, {
      shader: createShader2D({
        name: 'art',
        textures: { art: { filter: 'nearest' } },
        fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return texture(art, uv); }'
      }),
      textures: { art: quarters }
    }));
  }
);
cell(
  'a picture of numbers',
  middle((x, y) => [x < 16 ? 40 : 100, y < 16 ? 90 : 190, 200]),
  parent => {
    const node = bitmap(parent, white, 16, 16);
    return (node.material = createShaderMaterial2D(scope, {
      shader: createShader2D({
        name: 'data',
        textures: { map: { kind: 'data', filter: 'nearest' } },
        fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return vec4(texture(map, uv).rgb, 1.0); }'
      }),
      textures: { map: numbers }
    }));
  }
);
// The material is on the parent, so the position is that of the parent, over both of its pictures.
cell(
  'localPosition',
  (x, y) => (y < 32 ? [((x + 0.5) * 255) / 64, ((y + 0.5) * 255) / 64, 0] : BLACK),
  parent => {
    bitmap(parent, white, 0, 0);
    bitmap(parent, white, 32, 0);
    return (parent.material = createShaderMaterial2D(scope, {
      shader: createShader2D({
        name: 'place',
        fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return vec4(localPosition / 64.0, 0.0, 1.0); }'
      })
    }));
  }
);
cell(
  'uv over the picture',
  middle((x, y) => [((x + 0.5) * 255) / 32, ((y + 0.5) * 255) / 32, 0]),
  parent => {
    const node = bitmap(parent, white, 16, 16);
    return (node.material = createShaderMaterial2D(scope, {
      shader: createShader2D({
        name: 'uv',
        fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return vec4(uv, 0.0, 1.0); }'
      })
    }));
  }
);
cell(
  'padding of a filter',
  (x, y) => {
    const inside = x >= 16 && x < 48 && y >= 16 && y < 48,
      padded = x >= 8 && x < 56 && y >= 8 && y < 56;
    return inside ? [255, 255, 255] : padded ? [0, 0, 255] : BLACK;
  },
  parent => {
    const node = bitmap(parent, white, 16, 16),
      filter = createShaderFilter2D(scope, {
        shader: createShader2D({
          name: 'around',
          fragment:
            'vec4 customFragment(vec4 color, vec2 uv) { return color.a > 0.5 ? color : vec4(0.0, 0.0, 1.0, 1.0); }'
        }),
        padding: 8
      });
    node.filters = [filter];
    return filter;
  }
);
cell(
  'a filter reads beside itself',
  middle(x => (x < 8 ? [255, 0, 0] : x < 24 ? [0, 255, 0] : BLACK)),
  parent => {
    const node = bitmap(parent, halves, 16, 16),
      filter = createShaderFilter2D(scope, {
        shader: createShader2D({
          name: 'shift',
          uniforms: { pixels: { type: 'float', value: 0 } },
          fragment:
            'vec4 customFragment(vec4 color, vec2 uv) { return texture(source, uv + vec2(pixels * pixelSize.x, 0.0)); }'
        }),
        uniforms: { pixels: 8 }
      });
    node.filters = [filter];
    return filter;
  }
);
cell(
  'two filters and a fading parent',
  middle(() => [0, 63.75, 0]),
  parent => {
    const [swap, half] = [
      ['swap', 'vec4 customFragment(vec4 color, vec2 uv) { return color.grba; }'],
      ['half', 'vec4 customFragment(vec4 color, vec2 uv) { return vec4(color.rgb * vec3(1.0, 0.5, 1.0), color.a); }']
    ].map(([name, fragment]) => createShaderFilter2D(scope, { shader: createShader2D({ name, fragment }) }));
    const group = scope.use(new Sprite());
    group.graphics.beginFill(0xff0000);
    group.graphics.drawRect(16, 16, 32, 32);
    group.graphics.endFill();
    group.filters = [swap, half];
    group.alpha = 0.5;
    parent.addChild(group);
    return [swap, half];
  }
);
const legacyUniforms = { amount: { x: 0, y: 0.25 } };
cell(
  'CustomFilter',
  middle((x, y) => (y < 16 ? [0, 0, 0] : [191.25, 191.25, 191.25])),
  parent => {
    const filter = new CustomFilter(
      '',
      `precision mediump float;
varying vec2 vTextureCoord;
uniform sampler2D uSampler;
uniform vec2 amount;
void main() {
  vec4 c = texture2D(uSampler, vTextureCoord);
  gl_FragColor = vTextureCoord.y < 0.5 ? vec4(vec3(amount.x), 1.0) * c.a : vec4(c.rgb * amount.y, c.a);
}`,
      legacyUniforms
    );
    // A field deep in the uniforms, changed after the filter was made.
    legacyUniforms.amount.y = 0.75;
    const node = bitmap(parent, white, 16, 16);
    node.filters = [filter];
    return filter;
  }
);
cell(
  'time',
  middle(() => [255 * (clock % 1), 0, 0]),
  parent => {
    const node = bitmap(parent, white, 16, 16);
    return (node.material = createShaderMaterial2D(scope, {
      shader: createShader2D({
        name: 'time',
        fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return vec4(fract(time), 0.0, 0.0, 1.0); }'
      })
    }));
  }
);
cell(
  'corners that move',
  (x, y) => (y >= 16 + x / 4 && y < 48 + x / 4 && x < 32 ? [255, 255, 255] : BLACK),
  parent => {
    const node = bitmap(parent, white, 0, 16);
    return (node.material = createShaderMaterial2D(scope, {
      shader: createShader2D({
        name: 'slant',
        reach: 8,
        vertex: 'vec2 customVertex(vec2 position, vec2 uv) { return position + vec2(0.0, 8.0 * uv.x); }'
      })
    }));
  }
);
const live = createShader2D({
  name: 'live',
  fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return vec4(1.0, 0.0, 0.0, 1.0); }'
});
let liveColor = [255, 0, 0];
cell(
  'source replaced while it runs',
  middle(() => liveColor),
  parent => {
    const node = bitmap(parent, white, 16, 16);
    return (node.material = createShaderMaterial2D(scope, { shader: live }));
  }
);
const ground = await picture(64, 64, (x, y) => [4 * x, 4 * y, 255 * ((x >> 3) & 1), 255]);
await addDrawingCases({ game, cell, bitmap, picture, white, ground });

const WIDTH = CELL * COLUMNS,
  HEIGHT = CELL * ROWS;
const copy = new OffscreenCanvas(WIDTH, HEIGHT).getContext('2d', { willReadFrequently: true });
globalThis.__shaders = {
  /** Compiles every shader; `code` is SHADER2D_UNSUPPORTED on a Host without them. */
  async prepare() {
    try {
      const reports = await prepareShaders2D(
        game,
        cases.flatMap(one => one.uses)
      );
      return { code: null, reports };
    } catch (error) {
      // Without a Host that runs them, the sources can still be read.
      const reports = await Promise.all(cases.flatMap(one => one.uses).map(use => use.shader?.ready));
      return { code: error.code ?? String(error), reports: reports.filter(one => one !== undefined) };
    }
  },
  /** Draws a frame and gives, for each case, the points that are not the color they should be. */
  draw() {
    clock = game.engine.clock.elapsedSeconds;
    const drawn = game.drawFrame(game.frame) !== undefined;
    // What is erased shows the black page behind the canvas.
    copy.fillRect(0, 0, WIDTH, HEIGHT);
    copy.drawImage(canvas, 0, 0, WIDTH, HEIGHT);
    const { data } = copy.getImageData(0, 0, WIDTH, HEIGHT);
    return cases.map(({ name, expected }, index) => {
      const left = CELL * (index % COLUMNS),
        top = CELL * Math.floor(index / COLUMNS),
        wrong = [],
        // A case with a twin says what is due from what was drawn beside it.
        read = (x, y) => {
          const at = 4 * (WIDTH * (top + y) + left + x);
          return [...data.subarray(at, at + 3)];
        };
      let colored = false;
      // Eight by eight points, four pixels off every edge the cases have.
      for (let y = 4; y < CELL; y += 8)
        for (let x = 4; x < CELL; x += 8) {
          const seen = read(x, y),
            due = expected(x, y, read);
          colored ||= seen[0] !== seen[1] || seen[1] !== seen[2];
          if (seen.some((value, i) => Math.abs(value - due[i]) > 3)) wrong.push({ x, y, seen, due });
        }
      // Nothing drawn on both sides would look alike.
      if (expected.length === 3 && !colored) wrong.push({ x: 0, y: 0, seen: 'gray', due: 'colored' });
      return { name, drawn, wrong };
    });
  },
  async replace(color) {
    const report = await live.replaceSource({
      fragment: `vec4 customFragment(vec4 color, vec2 uv) { return vec4(${color.map(value => value.toFixed(1))}, 1.0); }`
    });
    if (report.state === 'ready') liveColor = color.map(value => 255 * value);
    return report;
  },
  replaceWrong: () => live.replaceSource({ fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return colour; }' }),
  async settle() {
    await game.host.whenIdle().catch(() => {});
  },
  status: () => ({
    size: [canvas.width, canvas.height],
    backend: game.backend,
    warnings: warnings.slice(),
    errors: errors.slice()
  }),
  stop: () => game.loop.stop(),
  start: () => game.loop.start()
};
await globalThis.__shaders.prepare();
game.loop.start();
globalThis.__shadersReady = true;
