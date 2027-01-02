// SPDX-License-Identifier: Apache-2.0
// What a game has to load. An ability a game does not use must leave its bundle: its shaders and classes may not run
// code when their file is loaded, and the renderers may not name them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import zlib from 'node:zlib';
import * as W from '@egret/engine/webgpu/world3d';
import { POST_EFFECTS_3D, PostEffectSet3D } from '../../packages/engine/dist/web/world3d/postEffects3D.js';

const root = fileURLToPath(new URL('../../', import.meta.url)),
  dist = path.join(root, 'packages/engine/dist');
/** Files of abilities that a game asks for by name. */
const ASKED = [
  'rendering/world3d/MassInstances3D.js',
  'rendering/world3d/massShader3D.js',
  'rendering/world3d/massSource3D.js',
  'rendering/world3d/terrainLayersShader3D.js',
  'rendering/world3d/Animation3D.js',
  'rendering/world3d/AnimationTexture3D.js',
  'web/world3d/temporalShaders3D.js',
  'web/world3d/postReflections3D.js',
  'web/world3d/postMotionBlur3D.js',
  'web/world3d/postExposure3D.js',
  'web/world3d/postLut3D.js'
];
/** The renderers draw crowds with these two, whoever makes them. */
const DRAWN = new Set(['rendering/world3d/Animation3D.js', 'rendering/world3d/AnimationTexture3D.js']);

/** Top-level statements of an emitted file that a bundler keeps although nobody reads what they make. */
function keptStatements(text) {
  const kept = [...text.matchAll(/^ {4}static \{/gm)].map(() => 'static block');
  for (const { 1: name, index, 0: head } of text.matchAll(/^(?:export )?const (\w+) = /gm)) {
    const value = text.slice(index + head.length);
    if (/^\/\* @__PURE__ \*\//.test(value)) continue;
    const plain = value.replace(/^(\/\*.*?\*\/\s*)+/, '');
    if (plain.startsWith('`')) {
      // A bundler cannot tell that putting a value into a text runs nothing.
      const [whole] = /^`(?:\\[^]|[^`\\])*`/.exec(plain);
      if (whole.includes('${') || !plain.slice(whole.length).startsWith(';')) kept.push(name);
    } else if (/^[A-Z][A-Z0-9_]*\s*\+/.test(plain) || /^[a-z]\w*\(/.test(plain)) kept.push(name);
    else if (/^\w+Array\.from\(/.test(plain)) kept.push(name);
  }
  return kept;
}

test('BN01 the files of an ability that a game asks for by name run nothing when they are loaded', () => {
  assert.deepEqual(
    keptStatements('const A = `a${1}`;\nexport const B = make({});\nconst C = A + `c`;\nconst D = `d`;\n'),
    ['A', 'B', 'C']
  );
  for (const file of ASKED) assert.deepEqual(keptStatements(fs.readFileSync(path.join(dist, file), 'utf8')), [], file);
});

test('BN02 the renderers know an effect once a game has made its settings, and in a fixed order', () => {
  // This file is a process of its own, and nothing above made any settings.
  assert.equal(POST_EFFECTS_3D.length, 0);
  const effects = new PostEffectSet3D(),
    keys = () => effects.for(W.createPostProcessSettings3D()).map(effect => effect.key);
  assert.deepEqual(keys(), []);
  const wrong = { ...W.createPostProcessSettings3D(), reflections: { enabled: true } };
  assert.throws(() => effects.for(wrong), {
    code: 'WORLD3D_INPUT_INVALID',
    message: /postProcess\.reflections must come from createScreenReflections3D, or be undefined/
  });
  W.createColorLut3D({ size: 2, data: new Float32Array(24) });
  W.createMotionBlur3D();
  const [first] = effects.for(W.createPostProcessSettings3D());
  W.createMotionBlur3D();
  W.createAutoExposure3D();
  W.createScreenReflections3D();
  W.createTemporalAA3D();
  assert.equal(keys().length, 5);
  assert.equal(new Set(keys()).size, 5);
  assert.equal(effects.list.includes(first), true, 'an effect made earlier stays the same one');
  const stages = effects.list.map(effect => effect.stage);
  assert.equal(stages[0], 'temporal');
  assert.match(effects.list.at(-1).key, /lut|grade/);
});

const esbuildPath = process.env.EGRET_PLAYER_ESBUILD,
  names = 'Scene3D,Mesh3D,createBoxGeometry3D',
  small = names + ',createStandardMaterial3D,createPerspectiveCamera3D,createDirectionalLight3D',
  // The most a game may load, in thousands of bytes after gzip. A few percent above what they are; raising one is a
  // decision to make every game larger, and belongs in the changelog.
  GAMES = {
    'a scene and a box': [46, `import {${names}} from '@egret/engine/world3d'; globalThis.x=[${names}]`],
    'a small WebGPU game': [
      281,
      `import {${small}} from '@egret/engine/world3d'; import {createWebGPURenderer3D} from '@egret/engine/webgpu/world3d';
      globalThis.x=[${small},createWebGPURenderer3D]`
    ],
    'a small WebGL2 game': [
      257,
      `import {${small}} from '@egret/engine/world3d'; import {createWebGL2Renderer3D} from '@egret/engine/webgl2/world3d';
      globalThis.x=[${small},createWebGL2Renderer3D]`
    ]
  };
test('BN03 a bundler leaves out what a small game does not use, and the rest keeps its size', {
  skip: !esbuildPath && 'Supply pinned esbuild 0.28.2 in EGRET_PLAYER_ESBUILD to weigh the bundles.'
}, async () => {
  const esbuild = createRequire(pathToFileURL(path.join(esbuildPath, 'package.json')))(esbuildPath),
    exported = JSON.parse(fs.readFileSync(path.join(root, 'packages/engine/package.json'), 'utf8')).exports,
    entries = {
      name: 'entries',
      setup: build =>
        build.onResolve({ filter: /^@egret\/engine/ }, ({ path: name }) => ({
          path: path.join(root, 'packages/engine', exported['.' + name.slice('@egret/engine'.length)].import)
        }))
    };
  for (const [game, [most, contents]] of Object.entries(GAMES)) {
    const built = await esbuild.build({
        stdin: { contents, resolveDir: root, loader: 'js' },
        bundle: true,
        minify: true,
        format: 'esm',
        write: false,
        metafile: true,
        outfile: 'game.js',
        logLevel: 'silent',
        plugins: [entries]
      }),
      size = zlib.gzipSync(built.outputFiles[0].contents, { level: 9 }).length / 1000,
      inputs = Object.entries(Object.values(built.metafile.outputs)[0].inputs);
    for (const file of ASKED) {
      if (contents.includes('Renderer3D') && DRAWN.has(file)) continue;
      const taken = inputs.find(([name]) => name.endsWith('engine/dist/' + file))?.[1].bytesInOutput ?? 0;
      assert.ok(taken < 1100, `${game} holds ${taken} bytes of ${file}`);
    }
    // Physics math uses some shared scratch vectors at module scope. A rendering-only
    // game must leave out the simulation class and its vehicle query.
    const physics = inputs.find(([name]) => name.endsWith('engine/dist/rendering/world3d/Physics3D.js'));
    assert.ok((physics?.[1].bytesInOutput ?? 0) < 2000, game + ' pulled in the physics solver');
    assert.ok(size <= most, `${game} is ${size.toFixed(1)} thousand bytes, more than ${most}`);
  }
});
