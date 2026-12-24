// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createShader2D} from '@egret/engine/shader2d';
import {createCapturedProjectEncoder} from '../scene/project-frame.mjs';
import {SHADER_BLENDS, SHADER_MAGIC} from '../scene/project-shaders.mjs';
import {createPlayerShaders, hasPlayerShaders} from './portable-shaders.mjs';
import {design, draws, fixture, renderer} from './wing-session.fixture.mjs';

/** A player that builds shaders when `finish` is called, or refuses them as `said`. */
function player(said) {
  const known = new Map(), states = new Map(), released = [], asked = [];
  return {known, released, asked,
    finish(state = 1) { for (const key of states.keys()) states.set(key, state); },
    projectShaderVersion:() => 1, shader2dLanguage:() => 'wgsl',
    shader2d(number, json) { known.set(number, JSON.parse(json)); return true; },
    shader2dState(number, blend) {
      const key = number + ':' + blend;
      asked.push(key);
      if (!states.has(key)) states.set(key, 0);
      return states.get(key);
    },
    shader2dLog:() => JSON.stringify(said ?? {}), releaseShader2d(number) { known.delete(number); released.push(number); }
  };
}
/** What the engine puts in a frame for a shader, as far as a player reads it. */
const program = (id, told = [], extra = {}) => ({id, name:id, drawing:'direct', alpha:'straight', appliesTint:false, rowVectors:1, usesTime:false,
  usesLocal:false, usesScreen:false, vertex:false, reach:0, grid:[1, 1], textures:[], text:() => ({text:'fn ' + id, bridge:[], lines:[]}),
  async prepare() {}, compiled(host) { told.push(['compiled', id, host]); }, report(host, finding) { told.push(['report', id, finding]); }, ...extra});
const signal = new AbortController().signal;

test('a program has a number once the player built it for the blend, and is asked for once in a frame', () => {
  const bridge = player(), told = [], shaders = createPlayerShaders(bridge, signal), one = program('one', told);
  assert.equal(hasPlayerShaders(bridge), true);
  assert.equal(hasPlayerShaders({...bridge, shader2dLog:undefined}), false);
  shaders.begin(false);
  for (let i = 0; i < 3; i++) assert.equal(shaders.programs.number(one, SHADER_BLENDS.normal, false), 0);
  assert.deepEqual([bridge.asked, bridge.known.get(1).fragment], [['1:0'], 'fn one']);
  bridge.finish();
  assert.equal(shaders.programs.number(one, SHADER_BLENDS.normal, false), 0);
  shaders.begin(false);
  assert.equal(shaders.programs.number(one, SHADER_BLENDS.normal, false), 1);
  // Another blend is another pipeline.
  assert.equal(shaders.programs.number(one, SHADER_BLENDS.screen, false), 0);
  shaders.begin(false);
  assert.equal(shaders.programs.number(one, SHADER_BLENDS.normal, false), 1);
  assert.deepEqual(told.map(([what, id, host]) => [what, id, host === shaders.host]), [['compiled', 'one', true]]);
  assert.equal(bridge.asked.filter(key => key === '1:0').length, 2);
  // On a surface without shaders everything is plain, and the game hears of it.
  const reasons = [];
  shaders.host.onRefused = (...all) => reasons.push(all);
  shaders.begin(true);
  assert.equal(shaders.programs.number(one, SHADER_BLENDS.normal, false), 0);
  assert.deepEqual(reasons, [['surface', 'one']]);
  shaders.clear();
  assert.deepEqual(bridge.released, [1]);
});

test('what the player says of a wrong program goes to its author once, and it is drawn without', async () => {
  const bridge = player({stage:'compile', part:'fragment', log:'unknown name', line:3}), told = [], shaders = createPlayerShaders(bridge, signal), bad = program('bad', told);
  shaders.begin(false);
  shaders.programs.number(bad, 0, false);
  bridge.finish(2);
  for (let i = 0; i < 3; i++) {
    shaders.begin(false);
    assert.equal(shaders.programs.number(bad, 0, false), 0);
  }
  assert.deepEqual(told, [['report', 'bad', {stage:'compile', target:'wgsl', part:'fragment', log:'unknown name', line:3}]]);
  // A driver that joins two functions does not always say which one it refuses, and nobody guesses.
  const joined = player({stage:'link', part:'other', log:'too many inputs'}), apart = createPlayerShaders(joined, signal);
  apart.begin(false);
  apart.programs.number(program('joined', told), 0, false);
  joined.finish(2);
  apart.begin(false);
  assert.equal(apart.programs.number(program('joined', told), 0, false), 0);
  assert.deepEqual(told.at(-1), ['report', 'joined', {stage:'link', target:'wgsl', log:'too many inputs'}]);
  // One that has no words in the language of the player is told of as well, after they were asked for.
  const mute = program('mute', told, {text:() => undefined});
  await shaders.host.prepareShaders2D([mute]);
  assert.equal(told.at(-1)[1], 'mute');
  assert.match(told.at(-1)[2].log, /wgsl/);
});

test('programs that are not drawn for long go where there are many', () => {
  const bridge = player(), shaders = createPlayerShaders(bridge, signal);
  shaders.begin(false);
  for (let i = 0; i < 64; i++) shaders.programs.number(program('p' + i), 0, false);
  for (let i = 0; i < 301; i++) {
    shaders.begin(false);
    shaders.programs.number(program('p0'), 0, false);
  }
  shaders.programs.number(program('new'), 0, false);
  assert.equal(bridge.known.size, 2);
  assert.equal(bridge.released.includes(1), false);
});

test('a Wing game draws with its shader when the player has built it, and hears why one has none', async () => {
  const bridge = player(), shaders = createPlayerShaders(bridge, signal, slot => game.currentPages().some(page => page.slot === slot && page.softened === true));
  const encoder = createCapturedProjectEncoder({...renderer, shaders:shaders.programs}), warnings = [];
  let egret, sprite, material, prepare;
  const start = async session => {
    ({egret} = session);
    await session.play({...design, onWarning:warning => warnings.push(warning), async setup(game) {
      const picture = game.scope.use(await game.browser.textureFromPixels(8, 8, new Uint8Array(256).fill(128)));
      sprite = new egret.Sprite();
      sprite.addChild(new egret.Bitmap(picture));
      game.world.addChild(sprite);
      const shader = egret.createShader2D({name:'flash', uniforms:{amount:{type:'float', value:.5}},
        fragment:'vec4 customFragment(vec4 color, vec2 uv) { return vec4(mix(color.rgb, vec3(1.0), amount), color.a); }'});
      sprite.material = material = egret.createShaderMaterial2D(game.scope, {shader});
      prepare = () => egret.prepareShaders2D(game.browser, [material]);
    }});
  };
  const one = fixture('2d', start);
  draws(one.host);
  one.host.shaders2D = shaders.host;
  one.host.sharedGameCapabilities = [...one.host.sharedGameCapabilities, 'ui.customShader2D'];
  const game = await one.open();
  let tick = 0;
  function frame() {
    one.elapse(16);
    const captured = game.capture(++tick), pages = new Map(game.currentPages().map(({source, slot}) => [source, slot]));
    shaders.begin(false);
    return new DataView(encoder.encode(captured, tick, pages).buffer);
  }
  await material.ready;
  assert.notEqual(frame().getUint32(0, true), SHADER_MAGIC);
  bridge.finish();
  const packet = frame();
  assert.equal(packet.getUint32(0, true), SHADER_MAGIC);
  // The opacities of the picture are those for linear light, and the function gets and gives those of a page.
  const suffix = packet.byteLength - 16 - 8 - 16 - 12;
  assert.deepEqual([packet.getUint16(suffix, true), packet.getUint32(suffix + 8, true) & 6], [1, 6]);
  assert.equal(packet.getFloat32(suffix + 12, true), .5);
  assert.deepEqual(warnings, []);
  assert.deepEqual((await prepare()).map(({name, state}) => [name, state]), [['flash', 'ready']]);
  await game.close();
});

test('what a shader erases from the stage is cut out of a group, and has the shape of its picture where none is free', async () => {
  for (const {others, hasRoom} of [{others:0, hasRoom:true}, {others:8, hasRoom:false}]) {
    const one = fixture('2d', async session => {
      const {egret} = session;
      await session.play({...design, async setup(game) {
        const picture = game.scope.use(await game.browser.textureFromPixels(8, 8, new Uint8Array(256).fill(128)));
        const add = () => game.world.addChild(new egret.Bitmap(picture));
        for (let i = 0; i < others; i++) add().renderEffect = {blurRadius:2};
        const cut = add();
        cut.blendMode = 'erase';
        cut.material = egret.createShaderMaterial2D(game.scope, {shader:egret.createShader2D({name:'hole',
          fragment:'vec4 customFragment(vec4 color, vec2 uv) { return vec4(color.rgb, 1.0 - uv.x); }'})});
        add();
      }});
    });
    draws(one.host);
    one.host.sharedGameCapabilities = [...one.host.sharedGameCapabilities, 'ui.customShader2D'];
    const game = await one.open();
    one.elapse(16);
    const {commands, materials} = game.capture(1);
    let depth = 0;
    const drawn = commands.flatMap(({kind, reason, shader, materialIndex}) => {
      if (kind !== 'barrier') return [[depth, materials[materialIndex].blend, shader !== undefined]];
      depth += reason === 'effect-enter' ? 1 : -1;
      return [];
    }).slice(-2);
    assert.deepEqual(drawn, hasRoom ? [[1, 'erase', true], [0, 'normal', false]] : [[0, 'normal', false], [0, 'normal', false]]);
    await game.close();
  }
});

test('a Wing game draws a CustomFilter of Egret 5 on a picture that is cut from a sheet', async () => {
  const bridge = player(), shaders = createPlayerShaders(bridge, signal), encoder = createCapturedProjectEncoder({...renderer, shaders:shaders.programs}), warnings = [];
  let filter;
  const one = fixture('2d', async session => {
    const {egret} = session;
    await session.play({...design, onWarning:warning => warnings.push(warning), async setup(game) {
      const sheet = game.scope.use(await game.browser.textureFromPixels(16, 8, new Uint8Array(512).fill(255))), cut = new egret.Bitmap(sheet);
      cut.sourceRect = {x:8, y:0, width:8, height:8};
      filter = new egret.CustomFilter('', 'precision mediump float; varying vec2 vTextureCoord; uniform sampler2D uSampler; void main(void) { gl_FragColor = texture2D(uSampler, vTextureCoord); }');
      cut.filters = [filter];
      game.world.addChild(cut);
    }});
  });
  draws(one.host);
  one.host.shaders2D = shaders.host;
  one.host.sharedGameCapabilities = [...one.host.sharedGameCapabilities, 'ui.customShader2D'];
  const game = await one.open();
  let tick = 0;
  function frame() {
    one.elapse(16);
    const captured = game.capture(++tick), pages = new Map(game.currentPages().map(({source, slot}) => [source, slot]));
    shaders.begin(false);
    return new DataView(encoder.encode(captured, tick, pages).buffer);
  }
  assert.equal((await filter.ready).state, 'ready');
  // It is drawn at once, and with its program as soon as the player has that.
  assert.notEqual(frame().getUint32(0, true), SHADER_MAGIC);
  bridge.finish();
  assert.equal(frame().getUint32(0, true), SHADER_MAGIC);
  assert.deepEqual(warnings, []);
  await game.close();
});
