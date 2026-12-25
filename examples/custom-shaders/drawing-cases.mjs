// SPDX-License-Identifier: Apache-2.0
// The cases of the page that hold custom shaders against what the engine draws without them. In a cell with a twin the
// left half is drawn plainly and the right half by a shader that only turns red to green, green to blue and blue to
// red, so each point on the right has to be the point on the left with its channels turned. The others are worked out.
import {
  Bitmap,
  createAssetRef,
  createAssetType,
  createImageData2D,
  createTexturedGeometry2D,
  createTextureView,
  isTexture,
  Mesh2D,
  NineSliceBitmap,
  Sprite
} from '@egret/engine';
import { createShader2D, createShaderFilter2D, createShaderMaterial2D, CustomFilter } from '@egret/engine/shader2d';

const BLACK = [0, 0, 0];

export async function addDrawingCases({ game, cell, bitmap, picture, white, ground }) {
  const { scope } = game;
  const plainShader = (name, body, more = {}) =>
    createShader2D({ name, fragment: `vec4 customFragment(vec4 color, vec2 uv) { ${body} }`, ...more });
  const turn = plainShader('turn', 'return color.brga;'),
    turned = createShaderMaterial2D(scope, { shader: turn }),
    turnedFilter = createShaderFilter2D(scope, { shader: turn });
  const same = (x, y, seen) => {
    if (x < 32) return seen(x, y);
    const [r, g, b] = seen(x - 32, y);
    return [b, r, g];
  };
  /** `make(parent)` twice: once as it is, and once with `apply(node)`. */
  const twin = (name, make, apply = node => void (node.material = turned), uses = [turned]) =>
    cell(name, same, parent => {
      for (const x of [0, 32]) {
        const half = scope.use(new Sprite());
        half.x = x;
        half.clipRect = { x: 0, y: 0, width: 32, height: 64 };
        parent.addChild(half);
        const node = make(half);
        if (x === 32) apply(node);
      }
      return uses;
    });

  // Codes over codes: what is drawn is 0.8, 0.4, 0.2 at half, what is under it 0.5.
  const pastel = createShaderMaterial2D(scope, {
      shader: plainShader('pastel', 'return vec4(0.8, 0.4, 0.2, 0.5);')
    }),
    over = [
      ['normal', (s, d) => s + d * 0.5],
      ['add', (s, d) => s + d],
      ['multiply', (s, d) => s * d + d * 0.5],
      ['screen', (s, d) => s + d * (1 - s)],
      ['erase', (_s, d) => d * 0.5]
    ];
  cell(
    'blend modes',
    (x, y) => {
      const mix = y < 48 ? over[Math.floor(x / 12)]?.[1] : undefined;
      return [0.4, 0.2, 0.1].map(s => 255 * (mix === undefined ? 128 / 255 : mix(s, 128 / 255)));
    },
    parent => {
      parent.graphics.beginFill(0x808080).drawRect(0, 0, 64, 64).endFill();
      over.forEach(([mode], i) => {
        const node = bitmap(parent, white, 12 * i, 0);
        node.scaleX = 12 / 32;
        node.scaleY = 48 / 32;
        node.material = pastel;
        node.blendMode = mode;
      });
      return pastel;
    },
    true
  );
  const ends = await picture(2, 1, x => (x === 0 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
  cell(
    // Light is mixed, as for every picture: halfway between black and white is 188. A repeated one goes on past its edge.
    'an extra picture between its pixels',
    (x, y) => (y < 32 ? [188, 188, 188] : x < 32 ? [0, 0, 0] : [255, 255, 255]),
    parent => {
      const material = createShaderMaterial2D(scope, {
        shader: plainShader(
          'between',
          'return uv.y < 0.5 ? texture(ends, vec2(0.5, 0.5)) : texture(tiles, vec2(uv.x + 3.0, 0.5));',
          { textures: { ends: {}, tiles: { filter: 'nearest', wrap: 'repeat' } } }
        ),
        textures: { ends, tiles: ends }
      });
      bitmap(parent, white, 0, 0, 2).material = material;
      return material;
    }
  );
  // This cell is in the first column. The picture hangs over the left edge of the canvas, and keeps the whole of its 0 to 1.
  cell(
    'a filter at the edge of the canvas',
    (x, y) => (x < 16 && y >= 16 && y < 48 ? [((x + 16.5) * 255) / 32, ((y - 15.5) * 255) / 32, 0] : BLACK),
    parent => {
      const filter = createShaderFilter2D(scope, { shader: plainShader('place', 'return vec4(uv, 0.0, 1.0);') });
      const group = scope.use(new Sprite());
      bitmap(group, white, 0, 0);
      group.x = -16;
      group.y = 16;
      group.filters = [filter];
      parent.addChild(group);
      return filter;
    }
  );
  const places = await picture(64, 64, (x, y) => [4 * x, 4 * y, 0, 255]);
  cell(
    // As in Egret 5: a picture alone counts over the whole image it is cut from, and a group over itself, upwards. Past
    // the edge both go on with their last texels.
    'a CustomFilter that reads beside a piece of an image',
    (x, y) => {
      if (y >= 32) return BLACK;
      return x < 32 ? [4 * Math.min(63, 32 + x + 16), 4 * (32 + y), 0] : [4 * x, 4 * (32 + Math.min(31, y + 8)), 0];
    },
    parent => {
      const source = by => `precision mediump float;
varying vec2 vTextureCoord;
uniform sampler2D uSampler;
void main() { gl_FragColor = texture2D(uSampler, vTextureCoord + ${by}); }`,
        alone = new CustomFilter('', source('vec2(0.25, 0.0)')),
        group = new CustomFilter('', source('vec2(0.0, -0.25)')),
        both = scope.use(new Sprite());
      const piece = (to, x, filter) => {
        const node = bitmap(to, places, x, 0);
        node.sourceRect = { x: 32, y: 32, width: 32, height: 32 };
        if (filter) node.filters = [filter];
      };
      piece(parent, 0, alone);
      piece(both, 32);
      bitmap(both, white, 32, 0).alpha = 0.0001;
      both.filters = [group];
      parent.addChild(both);
      return [alone, group];
    }
  );
  const inverse = plainShader('inverse', 'return vec4(1.0 - texture(screen, screenUv).rgb, 1.0);'),
    inverted = createShaderMaterial2D(scope, { shader: inverse });
  cell(
    // The left glass is over the picture; the right one is over the left one and what was drawn after it.
    'glass over what is drawn',
    (x, y) => {
      const under = [4 * x, 4 * y, 255 * ((x >> 3) & 1)];
      if (y < 16 || y >= 48) return under;
      if (x >= 24 && x < 32) return under;
      return x >= 40 && x < 48 ? [255, 255, 127] : under.map(value => 255 - value);
    },
    parent => {
      bitmap(parent, ground, 0, 0);
      bitmap(parent, white, 0, 16).material = inverted;
      const spot = scope.use(new Sprite());
      spot.graphics.beginFill(0x000080).drawRect(40, 16, 8, 32).endFill();
      parent.addChild(spot);
      const right = bitmap(parent, white, 24, 16);
      right.scaleX = 40 / 32;
      right.material = inverted;
      return inverted;
    }
  );
  cell(
    'a filter that reads what is behind its group',
    (x, y) => {
      const under = [4 * x, 4 * y, 255 * ((x >> 3) & 1)];
      return x >= 16 && x < 48 && y >= 16 && y < 48 ? under.map(value => 255 - value) : under;
    },
    parent => {
      bitmap(parent, ground, 0, 0);
      const filter = createShaderFilter2D(scope, { shader: inverse });
      const group = scope.use(new Sprite());
      bitmap(group, white, 0, 0);
      bitmap(group, white, 0, 0, 0.5);
      group.x = group.y = 16;
      group.filters = [filter];
      parent.addChild(group);
      return filter;
    }
  );
  cell(
    // Two columns: the middle of the picture goes down by 16, its sides stay.
    'a picture bent along its grid',
    (x, y) => {
      const down = x < 16 ? x + 0.5 : 31.5 - x;
      return x < 32 && y + 0.5 >= 8.25 + down && y + 0.5 < 40.25 + down ? [255, 255, 255] : BLACK;
    },
    parent => {
      const material = createShaderMaterial2D(scope, {
        shader: createShader2D({
          name: 'bend',
          grid: [2, 1],
          reach: 16,
          uniforms: { down: { type: 'float', value: 16 } },
          vertex:
            'vec2 customVertex(vec2 position, vec2 uv) { return position + vec2(0.0, down * (1.0 - abs(2.0 * uv.x - 1.0))); }'
        })
      });
      const node = bitmap(parent, white, 0, 8.25);
      node.material = material;
      return material;
    }
  );
  cell(
    'a shader with a mistake',
    (x, y) => (x >= 16 && x < 48 && y >= 16 && y < 48 ? [255, 255, 255] : BLACK),
    parent => {
      bitmap(parent, white, 16, 16).material = createShaderMaterial2D(scope, {
        shader: plainShader('mistake', 'return color + missing;')
      });
    }
  );

  // A piece of an atlas, trimmed and packed with a quarter turn: 24 by 20 of a picture of 28 by 40, at 4, 12 of it.
  const painted = (x, y) => [10 * x, 12 * y, x < 12 ? 40 : 220, y < 10 ? 255 : 128],
    pixels = new Uint8Array(4 * 64 * 64);
  for (let v = 0; v < 20; v++) for (let u = 0; u < 24; u++) pixels.set(painted(u, v), 4 * (64 * (30 + u) + 39 - v));
  const type = createAssetType('custom-shaders-pieces', isTexture);
  game.engine.assets.register(type, {
    load: async () =>
      createTextureView(createImageData2D({ width: 64, height: 64, pixels }), {
        packed: { x: 20, y: 30, width: 20, height: 24 },
        logicalWidth: 28,
        logicalHeight: 40,
        trimX: 2,
        trimY: 12,
        quarterTurn: 1
      }),
    dispose: value => value.dispose()
  });
  const turnedPiece = scope.use(
    await game.engine.assets.acquire(createAssetRef(type, 'piece'), { signal: scope.signal })
  );
  const colors = await picture(16, 16, (x, y) => [16 * x, 16 * y, x < 8 === y < 8 ? 255 : 60, 255]);

  twin('a turned and trimmed piece of an atlas', parent => bitmap(parent, turnedPiece, 2, 8, 1.1));
  twin('nine slices', parent => {
    const node = scope.use(
      new NineSliceBitmap(colors, {
        width: 28,
        height: 56,
        insets: { left: 5, top: 5, right: 5, bottom: 5 }
      })
    );
    node.x = 2;
    node.y = 4;
    parent.addChild(node);
    return node;
  });
  twin('a mesh', parent => {
    const node = scope.use(
      new Mesh2D(
        colors,
        createTexturedGeometry2D({
          // No point that is compared lies on a side, or on the edge of a texel.
          positions: new Float64Array([1.7, 6.9, 29.5, 2.2, 25.4, 60.7, 3.7, 49.7]),
          uvs: new Float64Array([0, 0, 1, 0, 1, 1, 0, 1]),
          lightColors: new Float64Array(16).fill(1),
          indices: new Uint32Array([0, 1, 2, 0, 2, 3])
        })
      )
    );
    parent.addChild(node);
    return node;
  });
  const words = [];
  for (let i = 0; i < 2; i++) words.push(await game.createLabel({ size: 30, color: 0xff4020 }));
  for (const label of words) label.text = 'W8';
  await Promise.all(words.map(label => label.ready));
  let word = 0;
  twin('words', parent => {
    const label = words[word++];
    label.display.x = 2;
    label.display.y = 12;
    parent.addChild(label.display);
    return label.display;
  });
  twin('shapes, cut and fading in a turned parent', parent => {
    const node = scope.use(new Sprite());
    node.graphics.beginFill(0xff8040, 0.75).drawCircle(16, 20, 13).endFill();
    node.graphics.beginFill(0x2060ff).drawRect(4, 30, 20, 26).endFill();
    node.rotation = 8;
    node.alpha = 0.6;
    parent.addChild(node);
    return node;
  });
  const blurred = { blurRadius: 2, outline: { color: 0x303030, width: 1 } };
  for (const count of [1, 2])
    twin(
      count === 1 ? 'a filter before a blur and an outline' : 'four filters before a blur and an outline',
      parent => {
        const group = scope.use(new Sprite());
        bitmap(group, turnedPiece, 2, 8);
        group.renderEffect = blurred;
        parent.addChild(group);
        return group;
      },
      // Four turns are one: an even and an odd number of filters leave their picture in different targets.
      node =>
        void (node.filters = count === 1 ? [turnedFilter] : [turnedFilter, turnedFilter, turnedFilter, turnedFilter]),
      [turnedFilter]
    );
  twin(
    'a filter in a filter, under a cut',
    parent => {
      const outer = scope.use(new Sprite()),
        inner = scope.use(new Sprite());
      outer.clipRect = { x: 4, y: 6, width: 22, height: 50 };
      // No point that is compared lies on the edge of a texel.
      bitmap(inner, colors, 0.25, 4.25, 1.5);
      bitmap(outer, colors, 8.25, 30.4, 1.25);
      outer.addChildAt(inner, 0);
      parent.addChild(outer);
      return outer;
    },
    node => {
      // Three turns are none, so the inner part has to end as turned as the rest.
      node.getChildAt(0).filters = [turnedFilter, turnedFilter, turnedFilter];
      node.filters = [turnedFilter];
    },
    [turnedFilter]
  );
  cell(
    // The place follows the corner: what is moved 16 to the right begins with a place of 16.
    'the place in an object whose corners move',
    (x, y) => (x >= 16 && x < 48 && y < 32 ? [4 * x + 2, 4 * y + 2, 0] : BLACK),
    parent => {
      const material = createShaderMaterial2D(scope, {
        shader: plainShader('moved place', 'return vec4(localPosition / 64.0, 0.0, 1.0);', {
          reach: 16,
          vertex: 'vec2 customVertex(vec2 position, vec2 uv) { return position + vec2(16.0, 0.0); }'
        })
      });
      bitmap(parent, white, 0, 0).material = material;
      return material;
    }
  );
  cell(
    // Light without alpha is added to what is under it, also when another filter has it in between.
    'light that goes through a second filter',
    (x, y) => (y < 32 ? [255, x < 32 ? 0 : 255, 0] : BLACK),
    parent => {
      const premultiplied = { alpha: 'premultiplied' },
        light = createShaderFilter2D(scope, {
          shader: plainShader('light', 'return vec4(1.0, 0.0, 0.0, 0.0);', premultiplied)
        }),
        through = createShaderFilter2D(scope, { shader: plainShader('through', 'return color;', premultiplied) });
      parent.graphics.beginFill(0x00ff00).drawRect(32, 0, 32, 32).endFill();
      bitmap(parent, white, 0, 0).filters = [light, through];
      bitmap(parent, white, 32, 0).filters = [light, through, through];
      return [light, through];
    },
    // Mixed as light, a color without alpha has no light to give on.
    true
  );
}
