// SPDX-License-Identifier: Apache-2.0
// One case of custom 2D shaders in each cell of 64 by 64, on the backend the address names: index.html?backend=webgpu.
// `space=linear` and `sampling=hardware` choose the other ways of mixing colors and of reading pictures.
// Every case says which color a pixel has by plain arithmetic, so verify.mjs compares what was drawn with numbers that
// no shader produced, or with the same object drawn without a shader. A person sees the cells.
import {
  Bitmap,
  createSequenceClip,
  createTexturedGeometry2D,
  Mesh2D,
  NineSliceBitmap,
  SequencePlayer,
  Sprite
} from '@egret/engine';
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
  ROWS = 16;
const canvas = document.querySelector('canvas'),
  warnings = [],
  errors = [];
const asked = new URLSearchParams(location.search),
  linear = asked.get('space') === 'linear';
const game = await createBrowserGame({
  canvas,
  width: CELL * COLUMNS,
  height: CELL * ROWS,
  backend: asked.get('backend') === 'webgpu' ? 'webgpu' : 'webgl2',
  // Colors mix as the values on screen, so a half of white over black is 128.
  blendSpace: linear ? 'linear' : 'srgb',
  webgl2Sampling: asked.get('sampling') === 'hardware' ? 'hardware' : 'exact',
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
/**
 * Adds a cell: `build(cell)` puts nodes into it, `expected(x, y, read, seen)` is the color at a pixel of it, where
 * `read(x, y)` is what the cell itself shows and `seen(name, x, y)` what another one does. `mixes` says that the numbers are those of colors mixed as they are seen.
 */
function cell(name, expected, build, mixes = false) {
  const index = cases.length,
    node = scope.use(new Sprite());
  node.x = CELL * (index % COLUMNS);
  node.y = CELL * Math.floor(index / COLUMNS);
  game.stage.addChild(node);
  const uses = build(node) ?? [];
  cases.push({ name, expected, node, mixes, uses: Array.isArray(uses) ? uses : [uses] });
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
  },
  true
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
  },
  true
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

// Colors that a blend mixes with a gray that is there already.
const ORANGE = [255, 127.5, 0],
  MODES = {
    normal: color => color,
    add: (color, under) => Math.min(255, color + under),
    multiply: (color, under) => (color * under) / 255,
    screen: (color, under) => color + under - (color * under) / 255,
    erase: () => 0
  };
cell(
  'every blend',
  (x, y) => {
    const mode = y < 32 ? Object.values(MODES)[Math.floor(x / 12)] : undefined;
    return ORANGE.map(color => (mode === undefined ? 100 : mode(color, 100)));
  },
  parent => {
    const under = scope.use(new Sprite());
    under.graphics.beginFill(0x646464);
    under.graphics.drawRect(0, 0, 64, 64);
    under.graphics.endFill();
    parent.addChild(under);
    const material = createShaderMaterial2D(scope, {
      shader: createShader2D({
        name: 'orange',
        fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return vec4(1.0, 0.5, 0.0, color.a); }'
      })
    });
    Object.keys(MODES).forEach((mode, i) => {
      const node = bitmap(parent, white, 12 * i, 0);
      node.scaleX = 12 / 32;
      node.blendMode = mode;
      node.material = material;
    });
    return material;
  },
  true
);
cell(
  'light added by premultiplied color',
  middle(() => [227.5, 100, 100]),
  parent => {
    const under = scope.use(new Sprite());
    under.graphics.beginFill(0x646464);
    under.graphics.drawRect(16, 16, 32, 32);
    under.graphics.endFill();
    parent.addChild(under);
    const node = bitmap(parent, white, 16, 16);
    return (node.material = createShaderMaterial2D(scope, {
      shader: createShader2D({
        name: 'glint',
        alpha: 'premultiplied',
        fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return vec4(0.5, 0.0, 0.0, 0.0); }'
      })
    }));
  },
  true
);
cell(
  'an extra picture that repeats',
  middle((x, y) => [x % 16 < 8 ? 0 : 255, y % 16 < 8 ? 0 : 255, 128]),
  parent => {
    const node = bitmap(parent, white, 16, 16);
    return (node.material = createShaderMaterial2D(scope, {
      shader: createShader2D({
        name: 'tiles',
        textures: {
          art: { wrap: 'repeat', filter: 'nearest' },
          map: { kind: 'data', wrap: 'repeat', filter: 'nearest' }
        },
        fragment: `vec4 customFragment(vec4 color, vec2 uv) {
  return vec4(texture(art, 2.0 * uv - 4.0).rgb * step(0.1, texture(map, 3.0 * uv).b), 1.0);
}`
      }),
      textures: { art: quarters, map: numbers }
    }));
  }
);
// Objects whose pixels are not plain arithmetic are drawn twice, without a shader and with one that turns their colors.
const turned = createShaderMaterial2D(scope, {
  shader: createShader2D({
    name: 'turned',
    fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return color.brga; }'
  })
});
function twice(name, build) {
  cell(name, undefined, build);
  cell(
    `${name}, with a shader`,
    (x, y, _read, seen) => {
      const [red, green, blue] = seen(name, x, y);
      return [blue, red, green];
    },
    parent => {
      build(parent);
      parent.material = turned;
      return turned;
    }
  );
}
const packed = await picture(64, 32, (x, y) => [4 * x, 8 * y, 255 - 4 * x, x < 60 ? 255 : 128]),
  clip = createSequenceClip(
    {
      atlasWidth: 64,
      atlasHeight: 32,
      frames: [
        {
          name: 'turned',
          x: 20,
          y: 4,
          width: 24,
          height: 20,
          durationSeconds: 1,
          layout: { sourceWidth: 28, sourceHeight: 26, trimX: 2, trimY: 1, packedRotation: 90 }
        }
      ]
    },
    'trim-rotation-v1'
  );
twice('a trimmed and turned atlas region', parent => {
  const node = bitmap(parent, packed, 4, 6, 2);
  scope.use(new SequencePlayer(node, clip)).applyAt(0);
});
twice('nine slices', parent => {
  const node = scope.use(
    new NineSliceBitmap(packed, { width: 56, height: 52, insets: { left: 6, top: 8, right: 10, bottom: 4 } })
  );
  node.x = node.y = 4;
  parent.addChild(node);
});
twice('a mesh', parent => {
  const node = scope.use(
    new Mesh2D(
      packed,
      createTexturedGeometry2D({
        positions: new Float64Array([2, 2, 60, 10, 50, 60, 8, 44]),
        uvs: new Float64Array([0, 0, 1, 0, 1, 1, 0, 1]),
        lightColors: new Float64Array(16).fill(1),
        indices: new Uint16Array([0, 1, 2, 0, 2, 3])
      })
    )
  );
  parent.addChild(node);
});
const labels = [];
twice('text', parent => {
  labels.push(
    game.createLabel({ text: 'Egret\n2D', fontSize: 22, color: 0xff8000 }).then(label => {
      label.display.x = label.display.y = 3;
      parent.addChild(label.display);
      return label.ready;
    })
  );
});
const turnedFilter = createShaderFilter2D(scope, {
  shader: createShader2D({
    name: 'turned filter',
    fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return color.brga; }'
  })
});
// A filter comes before the blur of its object, and both inside the rectangle that masks it.
const blurred = (parent, filters) => {
  const node = bitmap(parent, halves, 16, 16);
  node.filters = filters;
  node.renderEffect = { blurRadius: 4 };
  const masked = scope.use(new Sprite());
  masked.addChild(node);
  masked.mask = { x: 10, y: 10, width: 30, height: 50 };
  parent.addChild(masked);
};
cell('a blur and a mask', undefined, parent => blurred(parent, null));
cell(
  'a filter, a blur and a mask',
  (x, y, _read, seen) => {
    const [red, green, blue] = seen('a blur and a mask', x, y);
    return [blue, red, green];
  },
  parent => {
    blurred(parent, [turnedFilter]);
    return turnedFilter;
  }
);
// The two draws that read what is behind them share one copy of it.
const behind = createShaderMaterial2D(scope, {
  shader: createShader2D({
    name: 'behind',
    fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return vec4(1.0 - texture(screen, screenUv).rgb, 1.0); }'
  })
});
cell(
  'what is behind',
  (x, y) => {
    const under = x < 32 ? [255, 0, 0] : [0, 255, 0];
    return y >= 16 && y < 48 ? under.map(value => 255 - value) : under;
  },
  parent => {
    bitmap(parent, halves, 0, 0, 2);
    bitmap(parent, white, 0, 16).material = behind;
    bitmap(parent, white, 32, 16).material = behind;
    return behind;
  }
);
// In the first column, whose left edge is that of the canvas.
cell(
  'a filter at the edge of the canvas',
  (x, y) => (x < 24 && y >= 16 && y < 48 ? (x < 8 ? [255, 0, 0] : [0, 255, 0]) : BLACK),
  parent => {
    // What the filter reads at the left is beside the canvas: the picture begins 16 pixels before it.
    const node = bitmap(parent, halves, -16, 16),
      filter = createShaderFilter2D(scope, {
        shader: createShader2D({
          name: 'back',
          fragment:
            'vec4 customFragment(vec4 color, vec2 uv) { return texture(source, uv - vec2(8.0 * pixelSize.x, 0.0)); }'
        }),
        // As far as it reads beside itself: beside the canvas, no more than this is there.
        padding: 8
      });
    node.filters = [filter];
    return filter;
  }
);
cell(
  'a filter over what is behind',
  middle((x, y) => (y < 16 && x >= 8 ? [0, 0, 255] : x < 24 ? [255, 0, 0] : [0, 255, 0])),
  parent => {
    bitmap(parent, halves, 16, 16);
    const filter = createShaderFilter2D(scope, {
      shader: createShader2D({
        name: 'pane',
        fragment: `vec4 customFragment(vec4 color, vec2 uv) {
  return vec4(uv.y < 0.5 ? vec3(0.0, 0.0, 1.0) : texture(screen, screenUv - vec2(8.0 / 256.0, 0.0)).rgb, color.a);
}`
      })
    });
    const pane = bitmap(parent, white, 24, 16);
    pane.scaleX = 0.75;
    pane.filters = [filter];
    return filter;
  }
);

await Promise.all(labels);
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
    const pixel = (index, x, y) => {
      const at = 4 * (WIDTH * (CELL * Math.floor(index / COLUMNS) + y) + CELL * (index % COLUMNS) + x);
      return [...data.subarray(at, at + 3)];
    };
    const seenIn = (name, x, y) =>
      pixel(
        cases.findIndex(one => one.name === name),
        x,
        y
      );
    return cases.map(({ name, expected, mixes }, index) => {
      const wrong = [];
      if (expected === undefined || (linear && mixes)) return { name, drawn, wrong };
      const read = (x, y) => pixel(index, x, y);
      let colored = false;
      // Eight by eight points, four pixels off every edge the cases have.
      for (let y = 4; y < CELL; y += 8)
        for (let x = 4; x < CELL; x += 8) {
          const seen = read(x, y),
            due = expected(x, y, read, seenIn);
          colored ||= seen[0] !== seen[1] || seen[1] !== seen[2];
          if (seen.some((value, i) => Math.abs(value - due[i]) > 3)) wrong.push({ x, y, seen, due });
        }
      // Nothing drawn on both sides would look alike.
      if (expected.length > 2 && !colored) wrong.push({ x: 0, y: 0, seen: 'gray', due: 'colored' });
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
  /** The draw calls that 1,000 characters of one page add, each with a value of its own. */
  async letters() {
    const glyphs = scope.use(new Sprite()),
      count = () => game.host.getFrameDrawCalls();
    glyphs.material = createShaderMaterial2D(scope, { shader: tint });
    this.draw();
    const before = count();
    for (let i = 0; i < 1000; i++) {
      const glyph = bitmap(glyphs, packed, 4 * (i % 50), 500 - 4 * (i % 20), 0.2);
      glyph.sourceRect = { x: i % 48, y: i % 20, width: 12, height: 12 };
      glyph.setShaderParameter('amount', i / 1000);
    }
    game.stage.addChild(glyphs);
    await this.settle();
    this.draw();
    const calls = count() - before;
    glyphs.dispose();
    await this.settle();
    return calls;
  },
  resources: () => game.host.getSharedStatus().resources?.shaders,
  /** Takes the WebGL2 context away and gives it back, as a browser may at any time. */
  async lose() {
    const lost = canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
    const heard = name => new Promise(done => canvas.addEventListener(name, done, { once: true }));
    const away = heard('webglcontextlost');
    lost.loseContext();
    await away;
    const back = heard('webglcontextrestored');
    setTimeout(() => lost.restoreContext(), 50);
    await back;
  },
  stop: () => game.loop.stop(),
  start: () => game.loop.start()
};
await globalThis.__shaders.prepare();
game.loop.start();
globalThis.__shadersReady = true;
