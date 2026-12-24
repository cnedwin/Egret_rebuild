// SPDX-License-Identifier: Apache-2.0
// Frames with custom shaders whose colours can be computed: what the players of all systems draw them with is held to the
// same numbers. The engine reads the sources and captures the scenes, the scene layer writes the packets, and the colours
// that are expected are computed here from the formulas alone.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import * as egret from '@egret/engine';
import {Scene3D, createPerspectiveCamera3D} from '@egret/engine/world3d';
import {CustomFilter, createShader2D, createShaderFilter2D, createShaderMaterial2D} from '@egret/engine/shader2d';
import {createPortableWorld3D} from '../project/portable-world3d.mjs';
import {createPlayerShaders} from '../project/portable-shaders.mjs';
import {captureHost} from './scene.mjs';
import {createCapturedProjectEncoder} from './project-frame.mjs';

const WIDTH = 64, HEIGHT = 32, BACK = [32, 64, 96], TIME = .75;
const A = [100, 150, 200], B = [240, 30, 90], C = [10, 200, 250];
const light = code => code <= .04045 ? code / 12.92 : ((code + .055) / 1.055) ** 2.4;
const code = light => light <= .0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - .055;
const byte = value => Math.round(255 * code(Math.min(1, Math.max(0, value))));
/** Straight codes from 0 to 1 with an opacity, over the bytes of what is there. */
const over = (color, alpha = 1, under = BACK, mode = 'normal') => under.map((below, i) => {
  const s = light(Math.min(1, Math.max(0, color[i]))) * alpha, d = light(below / 255);
  return byte({normal:s + d*(1 - alpha), add:s + d, multiply:s*d + d*(1 - alpha), screen:s + d*(1 - s), erase:d*(1 - alpha)}[mode]);
});
const units = rgb => rgb.map(value => value / 255);
const solid = (width, height, color) => {
  const pixels = new Uint8Array(4*width*height);
  for (let i = 0; i < width*height; i++) pixels.set([...color.slice(0, 3), color[3] ?? 255], 4*i);
  return egret.createImageData2D({width, height, pixels});
};
const from = (width, height, color) => {
  const pixels = new Uint8Array(4*width*height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) pixels.set(color(x, y), 4*(y*width + x));
  return egret.createImageData2D({width, height, pixels});
};
// A picture whose texels all differ, with opacities, and the halves and the strip that the extra pictures are.
const texel = (x, y) => [30 + 28*x, 220 - 24*y, 60 + 9*x + 13*y, x === 0 ? 0 : 255 - 20*y];
const halves = (x) => x < 2 ? [0, 0, 0, 255] : [255, 255, 255, 255];
const PICTURES = {
  a:solid(8, 8, A), clear:solid(8, 8, [...A, 128]), many:from(8, 8, texel), halves:from(4, 4, halves), data:solid(4, 4, [16, 128, 224, 255]),
  packed:from(16, 8, (x, y) => x < 8 ? texel(x, y) : [255, 0, 255, 255])
};
const VIEWS = {
  a:{source:'a'}, clear:{source:'clear'}, many:{source:'many'}, halves:{source:'halves'}, data:{source:'data'}, sheet:{source:'packed'},
  // A packed picture that was turned and had its empty column taken away.
  turnedA:{source:'a', packed:{x:0, y:0, width:8, height:8}, logicalWidth:10, logicalHeight:11, trimX:1, trimY:2, quarterTurn:1},
  turned:{source:'packed', packed:{x:0, y:0, width:8, height:8}, logicalWidth:10, logicalHeight:11, trimX:1, trimY:2, quarterTurn:1}
};
const SOURCES = {
  same:{fragment:'return color;'},
  flash:{uniforms:{amount:{type:'float', value:.5}, to:{type:'color', value:0xffffff}}, fragment:'return vec4(mix(color.rgb, to, amount), color.a);'},
  uv:{fragment:'return vec4(uv, 0.0, 1.0);'},
  half:{fragment:'return vec4(color.rgb, color.a * 0.5);'},
  place:{fragment:'return vec4(localPosition / 16.0, 0.0, 1.0);'},
  screenPlace:{fragment:'return vec4(screenUv, time, 1.0);'},
  texels:{fragment:'return vec4(pixelSize * 2.0, 0.0, 1.0);'},
  outside:{fragment:'return texture(source, uv + vec2(0.5, 0.0));'},
  data:{textures:{map:{kind:'data', filter:'nearest'}}, fragment:'return texture(map, uv);'},
  smoothData:{textures:{map:{kind:'data', wrap:'repeat'}}, fragment:'return vec4(texture(map, vec2(0.5, 0.5)).rgb, 1.0);'},
  picture:{textures:{map:{}}, fragment:'return vec4(texture(map, vec2(0.5, 0.5)).rgb, 1.0);'},
  repeated:{textures:{map:{wrap:'repeat', filter:'nearest'}}, fragment:'return texture(map, uv * 2.0 + 1.0);'},
  invert:{fragment:'return vec4(1.0 - texture(screen, screenUv).rgb, color.a);'},
  moved:{reach:8, vertex:'return position + vec2(6.0, 4.0);'},
  nudged:{reach:8, vertex:'return position + pixelSize * 16.0 + vec2(time * 4.0, 0.0);'},
  bent:{reach:8, grid:[2, 1], vertex:'return position + vec2(0.0, uv.x > 0.4 && uv.x < 0.6 ? 8.0 : 0.0);'}
};
const FUNCTIONS = {fragment:'vec4 customFragment(vec4 color, vec2 uv)', vertex:'vec2 customVertex(vec2 position, vec2 uv)'};

/** Everything that the cases share: one engine with its pictures and shaders. */
async function open() {
  const engine = await egret.createEngine({host:captureHost()}), scope = engine.createScope(), leases = new Map(), shaders = new Map();
  const type = egret.createAssetType('shader-fixture', egret.isTexture);
  engine.assets.register(type, {load:async ({id}) => {
    const {source, ...view} = VIEWS[id];
    return view.packed ? egret.createTextureView(PICTURES[source], view) : egret.createTexture(PICTURES[source]);
  }, dispose:texture => texture.dispose()});
  for (const id of Object.keys(VIEWS)) leases.set(id, scope.use(await engine.assets.acquire(egret.createAssetRef(type, id), {signal:scope.signal})));
  for (const [name, {fragment, vertex, ...more}] of Object.entries(SOURCES)) {
    const shader = createShader2D({name, ...more, ...(fragment && {fragment:`${FUNCTIONS.fragment} { ${fragment} }`}), ...(vertex && {vertex:`${FUNCTIONS.vertex} { ${vertex} }`})});
    const report = await shader.ready;
    assert.equal(report.state, 'ready', name + JSON.stringify(report.messages));
    shaders.set(name, shader);
  }
  const made = (make, name, {uniforms, textures = {}, ...more} = {}) => make(scope, {shader:shaders.get(name), ...(uniforms && {uniforms}),
    textures:Object.fromEntries(Object.entries(textures).map(([key, id]) => [key, leases.get(id)])), ...more});
  const waiting = [];
  return {
    engine, scope, waiting,
    waits(filter) {
      waiting.push(filter);
      return filter;
    },
    /** A picture of 16 by 16 pixels, unless `size` says another. */
    picture(id, x, y, {size = 16, material, ...more} = {}) {
      const node = new egret.Bitmap(leases.get(id)), {logicalWidth = 8, logicalHeight = 8} = VIEWS[id];
      Object.assign(node, {x, y, scaleX:size / logicalWidth, scaleY:size / logicalHeight, ...more});
      if (material) node.material = material;
      engine.stage.addChild(node);
      return node;
    },
    group(filters, ...children) {
      const group = new egret.Sprite();
      group.filters = filters;
      for (const child of children) group.addChild(child);
      engine.stage.addChild(group);
      return group;
    },
    material:(name, more) => made(createShaderMaterial2D, name, more), filter:(name, more) => made(createShaderFilter2D, name, more),
    /** A filter with a source of Egret 5, of which `body` is what its main function does. */
    egret5(body, uniforms) {
      return this.waits(new CustomFilter('', `precision mediump float;\nvarying vec2 vTextureCoord;\nvarying vec4 vColor;\nuniform sampler2D uSampler;\nuniform float amount;\nvoid main(void) { ${body} }`, uniforms));
    }
  };
}
/** The probes of a box of 16 by 16 at a place: some of its pixels, each with the colour of its place in it. */
const probes = (left, top, color, tolerance = 1) => [[1, 1], [5, 9], [14, 2], [10, 13]].map(([x, y]) => [left + x, top + y, ...color((x + .5) / 16, (y + .5) / 16, x, y), tolerance]);
const flat = (left, top, color, tolerance) => probes(left, top, () => color, tolerance);

const EDGE = 1 / 64;
/**
 * Every pixel that the pictures alone decide, over what is under them: `[picture, matrix, tint, opacity, blend, clip]`
 * each, whose matrix `[a, b, c, d, x, y]` takes texels to the stage. The middle of a pixel that lies on a line between two
 * texels, or on an edge, may fall on either side of it, so such pixels are left out.
 */
function painted(pictures) {
  const all = [];
  for (let y = 0; y < HEIGHT; y++) pixels: for (let x = 0; x < WIDTH; x++) {
    let color = BACK;
    for (const {width, height, texel, matrix:[a, b, c, d, tx, ty], white = [1, 1, 1], black = [0, 0, 0], alpha = 1, mode, clip} of pictures) {
      const px = x + .5 - tx, py = y + .5 - ty, scale = a*d - b*c, u = (d*px - c*py) / scale, v = (a*py - b*px) / scale;
      const [left, top, right, bottom] = clip ?? [0, 0, width, height];
      if (u < left - EDGE || v < top - EDGE || u > right + EDGE || v > bottom + EDGE) continue;
      if ([u, v].some(at => Math.abs(at - Math.round(at)) <= EDGE)) continue pixels;
      const [r, g, blue, opacity] = texel(Math.floor(u), Math.floor(v));
      color = over([r, g, blue].map((value, i) => code(light(value / 255) * white[i] + (1 - light(value / 255)) * black[i])), opacity / 255 * alpha, color, mode);
    }
    all.push([x, y, ...color, 1]);
  }
  return all;
}

/** Each case builds a scene and says what is expected of it. */
const CASES = {
  parameters(s) {
    s.picture('a', 0, 0, {material:s.material('same')});
    s.picture('a', 16, 0, {material:s.material('flash')});
    s.picture('a', 32, 0, {material:s.material('flash', {uniforms:{amount:.25, to:0xff0000}})});
    s.picture('a', 48, 0);
    const mixed = (to, amount) => units(A).map((value, i) => value*(1 - amount) + to[i]*amount);
    return [...flat(0, 0, A, 0), ...flat(16, 0, over(mixed([1, 1, 1], .5))), ...flat(32, 0, over(mixed([1, 0, 0], .25))), ...flat(48, 0, A, 0), [40, 24, ...BACK, 0]];
  },
  places(s) {
    s.picture('a', 0, 0, {material:s.material('uv')});
    s.picture('a', 16, 0, {material:s.material('screenPlace')});
    // The units are those of the object: it is drawn twice as large as they are.
    s.picture('a', 32, 0, {material:s.material('place')});
    s.picture('a', 48, 0, {material:s.material('texels')});
    return [...probes(0, 0, (u, v) => over([u, v, 0])), ...probes(16, 0, (u, v) => over([(16 + 16*u) / WIDTH, 16*v / HEIGHT, TIME])),
      ...probes(32, 0, (u, v) => over([u / 2, v / 2, 0])), ...flat(48, 0, over([.25, .25, 0]))];
  },
  opacities(s) {
    s.picture('clear', 0, 0, {material:s.material('same')});
    s.picture('a', 16, 0, {material:s.material('half')});
    // The opacity of the object counts after the function.
    s.picture('a', 32, 0, {alpha:.25, material:s.material('half')});
    // The colours of white and of black that the object has count before it.
    s.picture('a', 48, 0, {sharedMaterial:egret.createSharedMaterial2D({light:[1, .25, 0, 1], dark:[0, 0, .5]}), material:s.material('flash', {uniforms:{amount:.5, to:0x0000ff}})});
    const tinted = units(A).map((value, i) => code(light(value) * [1, .25, 0][i] + (1 - light(value)) * [0, 0, .5][i]));
    return [...flat(0, 0, over(units(A), 128 / 255)), ...flat(16, 0, over(units(A), .5)), ...flat(32, 0, over(units(A), .125)),
      ...flat(48, 0, over([tinted[0] / 2, tinted[1] / 2, (tinted[2] + 1) / 2]))];
  },
  // The function returns what it gets, so everything is where and how it is without it. Both ways are held to the colours
  // of the formulas, not to each other: where a picture is not opaque, cards round the two up to 2 apart, and each by 1.
  pictures(s, plain) {
    const material = plain ? undefined : s.material('same');
    s.picture('many', 1, 1, {size:22, material});
    s.picture('turned', 26, 0, {size:20, material});
    const turned = s.picture('many', 58, 4, {size:18, rotation:30, alpha:.7, material, sharedMaterial:egret.createSharedMaterial2D({light:[1, .5, .25, .9], dark:[.1, 0, .3]})});
    turned.clipRect = {x:1, y:1, width:5, height:6};
    s.picture('many', 47, 22, {size:8, blendMode:'multiply', material});
    const many = {width:8, height:8, texel}, cos = Math.cos(Math.PI / 6) * 18 / 8, sin = Math.sin(Math.PI / 6) * 18 / 8;
    return painted([
      {...many, matrix:[22 / 8, 0, 0, 22 / 8, 1, 1]},
      // Of 10 by 11 units, whose left column and upper two rows were trimmed. It lies in its page turned by a quarter.
      {...many, matrix:[2, 0, 0, 20 / 11, 28, 40 / 11], texel:(x, y) => texel(7 - y, x)},
      {...many, matrix:[cos, sin, -sin, cos, 58, 4], white:[1, .5, .25], black:[.1, 0, .3], alpha:.7*.9, clip:[1, 1, 6, 7]},
      {...many, matrix:[1, 0, 0, 1, 47, 22], mode:'multiply'}
    ]);
  },
  blends(s) {
    for (const [i, blendMode] of ['add', 'multiply', 'screen'].entries()) s.picture('a', 16*i, 0, {blendMode, material:s.material('half')});
    // An eraser takes from the group that it is in.
    s.group([s.filter('same')], s.picture('a', 48, 0), s.picture('a', 48, 0, {blendMode:'erase', material:s.material('half')}));
    const color = units(A);
    return [...flat(0, 0, over(color, .5, BACK, 'add')), ...flat(16, 0, over(color, .5, BACK, 'multiply')), ...flat(32, 0, over(color, .5, BACK, 'screen')), ...flat(48, 0, over(color, .5))];
  },
  extras(s) {
    s.picture('a', 0, 0, {material:s.material('data', {textures:{map:'data'}})});
    s.picture('a', 16, 0, {material:s.material('smoothData', {textures:{map:'halves'}})});
    s.picture('a', 32, 0, {material:s.material('picture', {textures:{map:'halves'}})});
    s.picture('a', 48, 0, {material:s.material('repeated', {textures:{map:'halves'}})});
    // Half way between black and white: numbers are mixed as they are, colours as light.
    return [...flat(0, 0, [16, 128, 224], 0), ...flat(16, 0, over([.5, .5, .5])), ...flat(32, 0, over([.5, .5, .5].map(code))),
      ...probes(48, 0, (u) => (2*u) % 1 < .5 ? [0, 0, 0] : [255, 255, 255], 0)];
  },
  outside(s) {
    s.picture('a', 0, 0, {material:s.material('outside')});
    s.group([s.filter('outside')], s.picture('a', 32, 0));
    return [[4, 8, ...A, 1], [12, 8, ...BACK, 0], [36, 8, ...A, 1], [44, 8, ...BACK, 0]];
  },
  screen(s) {
    const invert = s.material('invert'), inverse = rgb => rgb.map(value => 255 - value);
    s.picture('a', 8, 0);
    s.picture('a', 0, 0, {material:invert});
    // The second one is on the first and right after it: it reads the same copy, and does not see what that drew.
    s.picture('a', 4, 0, {material:invert});
    // A filter sees what is behind its group.
    s.group([s.filter('invert')], s.picture('a', 40, 0));
    // The group is something else, so this one sees what the two before it drew.
    s.picture('a', 2, 4, {material:invert});
    return [[1, 2, ...inverse(BACK), 1], [3, 2, ...inverse(BACK), 1], [12, 2, ...inverse(A), 1], [19, 2, ...inverse(A), 1], [22, 8, ...A, 0], [50, 8, ...inverse(BACK), 1],
      [1, 8, ...inverse(BACK), 1], [5, 8, ...BACK, 1], [12, 8, ...A, 1], [19, 8, ...inverse(A), 1], [5, 18, ...inverse(BACK), 1]];
  },
  // A frame copies what is drawn so far 16 times. What reads the screen after that has the last copy, and in a group a new one.
  screenCopies(s) {
    const invert = s.material('invert'), inverse = rgb => rgb.map(value => 255 - value);
    for (let i = 0; i < 18; i++) {
      // Only what is seen counts as drawn, so each of the first pictures comes with a new copy.
      s.picture('a', 48, 16);
      s.picture('a', 0, 0, {material:invert});
      if (i < 3) s.picture('a', 100, 0);
    }
    s.group([s.filter('same')], s.picture('a', 24, 0), s.picture('a', 24, 0, {material:invert}));
    return [[8, 8, ...BACK, 1], [32, 8, ...inverse(A), 1]];
  },
  corners(s) {
    s.picture('a', 0, 0, {material:s.material('moved')});
    s.picture('a', 32, 0, {material:s.material('bent')});
    // The object is drawn twice as large as its units are, so it goes twice as far. A bent one goes down in its middle.
    return [[8, 6, ...BACK, 0], [14, 10, ...A, 0], [26, 22, ...A, 0], [28, 22, ...BACK, 0], [40, 8, ...BACK, 0], [40, 20, ...A, 0], [40, 30, ...A, 0], [33, 20, ...BACK, 0]];
  },
  // A vertex function knows the size of a texel, by the logical size of a picture that was trimmed and turned, and the time.
  texelsInCorners(s) {
    s.picture('a', 0, 0, {material:s.material('nudged')});
    s.picture('turnedA', 32, 0, {size:20, material:s.material('nudged')});
    return [[9, 12, ...BACK, 0], [10, 12, ...A, 0], [25, 12, ...A, 0], [26, 12, ...BACK, 0], [15, 3, ...BACK, 0], [15, 4, ...A, 0], [15, 19, ...A, 0], [15, 20, ...BACK, 0],
      [42, 12, ...BACK, 0], [43, 12, ...A, 0], [58, 12, ...A, 0], [59, 12, ...BACK, 0], [50, 5, ...BACK, 0], [50, 7, ...A, 0], [50, 20, ...A, 0], [50, 21, ...BACK, 0]];
  },
  filters(s) {
    s.group([s.filter('flash'), s.filter('half')], s.picture('a', 0, 0));
    s.group([s.filter('uv')], s.picture('a', 16, 0));
    s.group([s.filter('uv', {padding:4})], s.picture('a', 36, 4, {size:8}));
    s.group([s.filter('texels')], s.picture('a', 48, 0)).alpha = .5;
    const flashed = units(A).map(value => (value + 1) / 2);
    return [...flat(0, 0, over(flashed, .5)), ...probes(16, 0, (u, v) => over([u, v, 0])), ...probes(32, 0, (u, v) => over([u, v, 0])), ...flat(48, 0, over([.125, .125, 0], .5))];
  },
  // A filter that knows the place of a pixel in the units of the node that has it.
  placeInFilter(s) {
    s.group([s.filter('place')], s.picture('a', 0, 0));
    return probes(0, 0, (u, v) => over([u, v, 0]));
  },
  // Materials inside a group that has no shader of its own, and that needs no more than one plane.
  insideGroup(s) {
    const group = s.group(null, s.picture('a', 0, 0, {material:s.material('flash')}), s.picture('a', 32, 0));
    group.renderEffect = {colorMatrix:[0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0]};
    return [...flat(0, 0, units(A).map(value => (value + 1) / 2).reverse().map(value => 255 * value), 1), ...flat(32, 0, [...A].reverse(), 1)];
  },
  // Over a World3D scene, here its background alone, whose colours are light: a shader that reads what is drawn sees it.
  world(s) {
    s.picture('a', 0, 0, {material:s.material('half')});
    s.picture('a', 32, 0, {material:s.material('invert')});
    return [...flat(0, 0, over(units(A), .5, [255, 188, 0])), ...flat(32, 0, [0, 67, 255], 2), [24, 24, 255, 188, 0, 1]];
  },
  // Sources of Egret 5: what they are given and give is multiplied by the opacity.
  egret5(s) {
    const filter = (body, uniforms) => s.egret5(body, uniforms);
    s.picture('clear', 0, 0, {filters:[filter('gl_FragColor = texture2D(uSampler, vTextureCoord);')]});
    s.picture('clear', 16, 0, {filters:[filter('gl_FragColor = texture2D(uSampler, vTextureCoord) * amount;', {amount:.5})]});
    s.picture('a', 32, 0, {filters:[filter('gl_FragColor = vec4(0.5, 0.0, 0.0, 0.0);')]});
    // Such a source has the opacity of the object as a colour, and multiplies by it itself.
    s.picture('a', 48, 0, {alpha:.5, filters:[filter('gl_FragColor = vec4(vTextureCoord, 0.0, 1.0) * vColor;')]});
    const more = BACK.map((below, i) => byte(light(below / 255) + (i === 0 ? light(.5) : 0)));
    return [...flat(0, 0, over(units(A), 128 / 255), 1), ...flat(16, 0, over(units(A), 64 / 255), 1), ...flat(32, 0, more, 1), ...probes(48, 0, (u, v) => over([u, v, 0], .5), 1)];
  },
  // Their coordinates run over the whole image that a picture is cut from. They read its neighbours there, past the edge of
  // the image or of the picture of a filter its last texels, and codes that are mixed as they are.
  egret5Edges(s) {
    const [left, right] = [0, 8].map(x => ({x, y:0, width:8, height:8})), beside = 'gl_FragColor = texture2D(uSampler, vTextureCoord + vec2(0.5, 0.0));';
    s.picture('sheet', 0, 0, {sourceRect:right, filters:[s.egret5('gl_FragColor = vec4(vTextureCoord, 0.0, 1.0);')]});
    s.picture('sheet', 16, 0, {sourceRect:left, filters:[s.egret5(beside)]});
    s.picture('sheet', 32, 0, {sourceRect:right, filters:[s.egret5(beside)]});
    s.picture('halves', 48, 0, {size:32, filters:[s.egret5('gl_FragColor = texture2D(uSampler, vec2(0.5, 0.5));')]});
    s.picture('a', 0, 16, {filters:[s.egret5(beside), s.egret5('gl_FragColor = texture2D(uSampler, vTextureCoord);')]});
    return [...probes(0, 0, (u, v) => over([.5 + u / 2, v, 0])), ...flat(16, 0, [255, 0, 255]), ...flat(32, 0, [255, 0, 255]), ...flat(48, 0, [128, 128, 128]), ...flat(0, 16, A)];
  }
};

/** Writes the packets, their pictures and, for each language of a player, what is registered for them. */
export async function writeShaderFixtures(dir) {
  const cases = [];
  for (const [name, build] of Object.entries(CASES)) for (const plain of name === 'pictures' ? [true, false] : [false]) {
    const scene = await open(), title = plain ? name + '-plain' : name, programs = {};
    try {
      const expected = build(scene, plain);
      for (const filter of scene.waiting) assert.equal((await filter.ready).state, 'ready');
      const captured = scene.engine.captureSharedFrame({width:WIDTH, height:HEIGHT, clearColor:BACK.reduce((all, value) => 256*all + value), ...(name === 'world' ? {clearAlpha:0, outputAlpha:'premultiplied'} : {clearAlpha:1, outputAlpha:'opaque'})});
      const frame = {...captured, time:TIME}, slots = new Map([...new Set(frame.pages.map(page => page.source))].map((source, i) => [source, i + 1]));
      let packet;
      for (const language of ['wgsl', 'glsl', 'msl']) {
        const known = [];
        const shaders = createPlayerShaders({shader2dLanguage:() => language, shader2d(number, text) { known.push({number, text}); return true; },
          shader2dState:() => 1, shader2dLog:() => '{}', releaseShader2d() {}}, scene.scope.signal);
        await Promise.all((frame.shaders ?? []).map(shader => shader.prepare(language)));
        const encoder = createCapturedProjectEncoder({affineClip:true, spineTintScreen:true, groupErase:true, shaders:shaders.programs});
        shaders.begin(false);
        packet = encoder.encode(frame, cases.length + 1, slots);
        if (name === 'world') {
          const scene3d = new Scene3D(), camera = createPerspectiveCamera3D({aspect:WIDTH / HEIGHT});
          scene3d.background = [1, .5, 0];
          scene3d.addChild(camera);
          packet = createPortableWorld3D(() => ({scene:scene3d, camera}), {composableWorld3D:true, residentGeometry:true, streamGeometry:true}).encode(packet, new Map(), 1, cases.length);
        }
        programs[language] = known;
      }
      if (name !== 'world') assert.equal(new DataView(packet.buffer, packet.byteOffset).getUint8(3) === 57, !plain, title);
      writeFileSync(join(dir, title + '.bin'), packet);
      const pages = [...slots].map(([source, slot]) => {
        const file = `${title}-${slot}.rgba`;
        writeFileSync(join(dir, file), egret.copyImageData2DPixels(source));
        return {slot, width:source.width, height:source.height, file};
      });
      cases.push({name:title, physical:[WIDTH, HEIGHT], pages, programs, expected:expected ?? [], ...(name === 'world' && {world:true})});
    } finally {
      scene.scope.dispose();
      await scene.engine.dispose();
    }
  }
  writeFileSync(join(dir, 'project-shaders.json'), JSON.stringify({logical:[WIDTH, HEIGHT], cases}));
  return cases;
}
