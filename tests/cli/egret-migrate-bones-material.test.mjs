// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as sdk from '@egret/engine';
import { createLegacyBones } from '../../tools/egret-migrate/legacy-bones.mjs';
import { convertDragonBones } from '../../tools/egret-migrate/dragonbones.mjs';
import { inspectLegacyProject } from '../../tools/egret-migrate/inspect.mjs';
import { runGapReport } from '../../tools/egret-migrate/gap-report.mjs';

import { PNG } from 'pngjs';
import { paddedBonePage } from '../../tools/egret-migrate/legacy-assets.mjs';
test('only a complete, transparent, nonoverlapping ring admits page sampling', () => {
  const atlas = {
    width: 8,
    height: 4,
    regions: [{ rect: { x: 1, y: 1, width: 2, height: 2 } }, { rect: { x: 4, y: 1, width: 2, height: 2 } }]
  };
  const data = Buffer.alloc(128);
  data[39] = 255;
  const check = () => paddedBonePage(atlas, PNG.sync.write({ width: 8, height: 4, data }));
  assert.deepEqual(check(), [
    [1, 1, 2, 2],
    [4, 1, 2, 2]
  ]);
  data[3] = 1;
  assert.equal(check(), undefined);
  data[3] = 0;
  atlas.regions[1].rect.x = 3;
  assert.equal(check(), undefined);
  atlas.regions[1].rect.x = 2;
  assert.equal(check(), undefined);
  atlas.regions[1].rect.x = 5;
  assert.ok(check());
  atlas.regions[1].rect.x = 6;
  assert.equal(check(), undefined);
  atlas.regions[1].rect.x = 5;
  atlas.regions[1].rotated = true;
  assert.equal(check(), undefined);
});

async function withActor(
  { tint, rotated = false, pixelArt = false, older = false, web = true, padded, matching = true, blendMode = 'add' },
  run
) {
  const engine = await sdk.createEngine({
    host: { surface: {}, start() {}, stop() {}, async close() {}, setTimeout: () => () => {} }
  });
  try {
    const scope = engine.createScope();
    const type = sdk.createAssetType('bone-material', sdk.isTexture);
    engine.assets.register(type, {
      async load() {
        return sdk.createTexture(sdk.createImageData2D({ width: 8, height: 4, pixels: new Uint8Array(128) }));
      },
      dispose(v) {
        v.dispose();
      }
    });
    const lease = scope.use(await engine.assets.acquire(sdk.createAssetRef(type, 'atlas')));
    const bind = [0, 0, 0, 0, 1, 1];
    const regions = [
      { name: 'plain', rect: { x: 0, y: 0, width: 4, height: 2 } },
      { name: 'other', rect: { x: 4, y: 0, width: 4, height: 2 }, rotated }
    ];
    if (padded) for (const [i, r] of regions.entries()) r.rect = { x: 1 + 3 * i, y: 1, width: 2, height: 2 };
    const data = {
      schema: 'egret.migrate-bones/1',
      schemaVersion: 1,
      name: 'test',
      atlas: { name: 'test', width: 8, height: 4, regions, paddedPage: padded && { texture: 'page', bounds: padded } },
      armatures: [
        {
          name: 'actor',
          bones: [{ name: 'root', parent: -1, bind, alpha: 1 }],
          frameRate: 8,
          defaultClip: null,
          slots: [
            {
              name: 'hand',
              bone: 0,
              displayIndex: 0,
              alpha: 1,
              colorAlpha: 1,
              colorTint: tint,
              blendMode,
              attachments: regions.map(r => ({ ...r, bind, anchor: [0, 0] }))
            }
          ],
          clips: []
        }
      ]
    };
    const api = older
      ? {
          ...sdk,
          createSharedMaterial2D(d) {
            if (d.filter === 'linear-srgb') throw new TypeError('Unsupported filter');
            return sdk.createSharedMaterial2D(d);
          }
        }
      : sdk;
    const { EgretFactory } = createLegacyBones({
      sdk: api,
      game: { engine, stage: engine.stage, scope },
      getTexture: () => lease,
      pixelArt,
      codeFilter: web,
      matchesPage: (_, n) => matching && n === 'page'
    });
    const factory = EgretFactory.factory;
    factory.parseDragonBonesData(data);
    factory.parseTextureAtlasData(data, null);
    const actor = factory.buildArmatureDisplay('actor');
    engine.stage.addChild(actor);
    const active = () => {
      const nodes = Array.from({ length: actor.numChildren }, (_, i) => actor.getChildAt(i)).filter(n => n.visible);
      assert.equal(nodes.length, 1);
      return nodes[0];
    };
    run(actor.armature.getSlots()[0], active, actor);
    actor.dispose();
  } finally {
    await engine.dispose();
  }
}
test('classic neutral slots smooth by default and allow an explicit pixel-art override', async () => {
  await withActor({}, (slot, active) => {
    const initial = active().sharedMaterial;
    assert.equal(initial.filter, 'linear-srgb');
    assert.equal(initial.samplingDomain, 'region');
    assert.equal(initial.blend, 'add-accumulate');
    slot.displayIndex = 1;
    assert.equal(active().sharedMaterial, initial);
    slot.display.smoothing = false;
    assert.equal(active().sharedMaterial.filter, 'nearest');
    slot.display.smoothing = true;
    assert.equal(active().sharedMaterial.filter, 'linear-srgb');
  });
  await withActor({ pixelArt: true }, (_, active) => assert.equal(active().sharedMaterial.filter, 'nearest'));
  await withActor({ older: true }, (_, active) => assert.equal(active().sharedMaterial.filter, 'linear'));
});
test('a newer SDK with a native frame encoder keeps a supported filter', async () => {
  await withActor({ web: false }, (slot, active) => {
    assert.equal(active().sharedMaterial.filter, 'linear');
    slot.display.smoothing = false;
    assert.equal(active().sharedMaterial.filter, 'nearest');
  });
});
test('plain slots preserve an explicitly inherited material on pose changes', async () => {
  await withActor({ blendMode: 'normal' }, (slot, active, actor) => {
    actor.sharedMaterial = sdk.createSharedMaterial2D({ blend: 'multiply-factor' });
    slot.displayIndex = 1;
    assert.equal(active().sharedMaterial, null);
    actor.sharedMaterial = null;
    slot.displayIndex = 0;
    assert.equal(active().sharedMaterial.filter, 'linear-srgb');
  });
});
test('stopped displays respond immediately to material and blend changes without advancing the pose', async () => {
  await withActor({ blendMode: 'normal' }, (slot, active, actor) => {
    const node = active();
    const previous = node.sharedMaterial;
    const multiply = sdk.createSharedMaterial2D({ blend: 'multiply-factor' });
    actor.sharedMaterial = multiply;
    assert.equal(actor.sharedMaterial, multiply);
    assert.equal(node.sharedMaterial, null);
    actor.sharedMaterial = null;
    assert.equal(node.sharedMaterial, previous);
    actor.blendMode = 'add';
    assert.equal(actor.blendMode, 'add');
    assert.equal(node.sharedMaterial, null);
    slot.display.smoothing = false;
    actor.sharedMaterial = null;
    assert.equal(node.sharedMaterial.filter, 'nearest');
    assert.equal(active(), node);
  });
  await withActor({ tint: [0.5, 1, 1, 0, 0, 0] }, (_, active, actor) => {
    const original = active().sharedMaterial;
    actor.blendMode = 'multiply';
    assert.equal(active().sharedMaterial, original);
  });
});

test('padding evidence is bound to the registered page and the converted rectangles', async () => {
  const padded = [
    [1, 1, 2, 2],
    [4, 1, 2, 2]
  ];
  for (const [options, domain] of [
    [{ padded }, 'page'],
    [{ padded, matching: false }, 'region'],
    [{ padded, rotated: true }, 'region'],
    [{ padded: [padded[0], [5, 1, 2, 2]] }, 'region']
  ]) {
    await withActor(options, (_, active) => assert.equal(active().sharedMaterial.samplingDomain, domain));
  }
});
test('sustained tint follows the actual display through rotated, hidden and custom attachments', async () => {
  // Egret 5 shows a white texel under a red multiplier of 0.5 as code 128 (c' = c * M + O on straight sRGB
  // codes). The material's light term is linear light, so it holds the decoded 0.5, stored as a 32-bit float.
  const halfRed = Math.fround(decode(0.5));
  await withActor({ rotated: true, tint: [0.5, 1, 1, 0, 0, 0] }, (slot, active) => {
    for (const i of [0, 1, 0, 1]) {
      slot.displayIndex = i;
      const b = active();
      assert.equal(b.sharedMaterial.light[0], halfRed);
      assert.equal(b.sharedMaterial.samplingDomain, 'region');
      assert.equal(b.sharedMaterial.blend, 'add-accumulate');
      assert.equal(slot.display, b);
      slot.visible = false;
      slot.visible = true;
      assert.equal(active(), b);
    }
    const custom = new sdk.DisplayObjectContainer();
    slot.display = custom;
    assert.equal(active(), custom);
    assert.equal(custom.sharedMaterial, null);
    slot.displayIndex = 0;
    assert.equal(active().sharedMaterial.light[0], halfRed);
  });
});

// Classic Egret 5 DragonBones slot colour: the Egret slot writes the multipliers on the diagonal of an
// egret.ColorMatrixFilter and the offsets in its fifth column, and the filter works on straight colour codes,
// clamping each result. Per channel, on the straight 8-bit sRGB code c of a texel, with M = rM / 100 and
// O = rO / 255: c' = clamp(c * M + O, 0, 1).
const classic = (c, M, O) => Math.min(1, Math.max(0, c * M + O));
// The engine's two-colour material term, written out from the shared render profile contract: light L and
// dark K are linear-light coefficients, and an opaque texel of straight sRGB code c shows
// E(D(c) * L + (1 - D(c)) * K), with D and E the standard sRGB decode and encode. This is a CPU model of both
// Hosts' formula, not a browser pixel.
const decode = v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const encode = v => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const shown = (c, L, K) => encode(Math.min(1, Math.max(0, decode(c) * L + (1 - decode(c)) * K)));
// Tolerances, in 8-bit codes. The material stores its coefficients as 32-bit floats, so an exact case keeps a
// margin far below one code. A tint maps to light D(min(1, M + O)) and dark D(O): exact on black and white
// texels while M + O <= 1 and on every texel of a flat colour (M = 0). Over all texels a multiplier-only tint
// (O = 0) comes within 7.5 codes of Egret 5 and a mixed tint with M + O <= 1 within 27.
const EXACT = 0.01;
const MULTIPLIER_ONLY = 7.5;
const MIXED = 27;
const everyCode = Array.from({ length: 256 }, (_, code) => code);

/** The largest difference in 8-bit codes, over the given straight codes and the three channels, from Egret 5. */
function codesFromClassic(material, tint, codes) {
  let worst = 0;
  for (let channel = 0; channel < 3; channel++)
    for (const code of codes) {
      const c = code / 255;
      const own = shown(c, material.light[channel], material.dark[channel]);
      worst = Math.max(worst, Math.abs(own - classic(c, tint[channel], tint[3 + channel])) * 255);
    }
  return worst;
}

test('a white flash shows white on white, mid-grey and black texels as in Egret 5', async () => {
  const flash = [0, 0, 0, 1, 1, 1];
  await withActor({ tint: flash }, (_, active) => {
    const { light, dark } = active().sharedMaterial;
    for (const code of [255, 128, 0])
      for (let channel = 0; channel < 3; channel++)
        assert.equal(
          Math.round(255 * shown(code / 255, light[channel], dark[channel])),
          255,
          'texel ' + code + ' channel ' + channel
        );
    assert.ok(codesFromClassic(active().sharedMaterial, flash, everyCode) <= EXACT);
  });
});

test('flashes, multiplied and mixed slot tints stay within named tolerances of the classic transform', async () => {
  const cases = [
    // [label, [rM, gM, bM, rO, gO, bO] as fractions, straight codes compared, tolerance in codes]
    ['grey flash, a flat colour', [0, 0, 0, 0.5, 0.25, 128 / 255], everyCode, EXACT],
    ['half flash on black and white', [0.5, 0.5, 0.5, 0.5, 0.5, 0.5], [0, 255], EXACT],
    ['half flash', [0.5, 0.5, 0.5, 0.5, 0.5, 0.5], everyCode, MIXED],
    ['multiplier-only tint on black and white', [0.5, 0.245, 0.8, 0, 0, 0], [0, 255], EXACT],
    ['multiplier-only tint', [0.5, 0.245, 0.8, 0, 0, 0], everyCode, MULTIPLIER_ONLY],
    ['mixed tint on black and white', [0.6, 0.6, 0.3, 0.2, 102 / 255, 0.7], [0, 255], EXACT],
    ['mixed tint', [0.6, 0.6, 0.3, 0.2, 102 / 255, 0.7], everyCode, MIXED]
  ];
  for (const [label, tint, codes, tolerance] of cases)
    await withActor({ tint }, (_, active) => {
      const worst = codesFromClassic(active().sharedMaterial, tint, codes);
      assert.ok(worst <= tolerance, label + ': ' + worst.toFixed(2) + ' codes from Egret 5, allowed ' + tolerance);
    });
});

// One armature with two slots: `glow` passes full scale in its own colour and in two clips, `body` never does.
function saturatingSkeleton() {
  return {
    name: 'hero',
    version: '5.5',
    frameRate: 24,
    armature: [
      {
        name: 'hero',
        bone: [{ name: 'root' }],
        slot: [
          { name: 'glow', parent: 'root', color: { rM: 100, rO: 26 } },
          { name: 'body', parent: 'root', color: { rM: 60, rO: 102, gM: 0, gO: 255 } }
        ],
        skin: [
          {
            slot: [
              { name: 'glow', display: [{ name: 'img' }] },
              { name: 'body', display: [{ name: 'img' }] }
            ]
          }
        ],
        animation: [
          {
            name: 'idle',
            duration: 2,
            slot: [
              {
                name: 'glow',
                colorFrame: [
                  { duration: 1, value: { gM: 80, gO: 102 } },
                  { duration: 1, value: { bM: 100, bO: 51 } }
                ]
              }
            ]
          },
          {
            name: 'hit',
            duration: 2,
            slot: [
              {
                name: 'glow',
                colorFrame: [
                  { duration: 1, value: { rM: 80, rO: 153 } },
                  { duration: 1, value: { bM: 100, bO: 255 } }
                ]
              },
              { name: 'body', colorFrame: [{ duration: 2, value: { rM: 0, rO: 255 } }] }
            ]
          }
        ]
      }
    ]
  };
}
const saturatingAtlas = {
  name: 'hero',
  imagePath: 'hero_tex.png',
  width: 8,
  height: 4,
  SubTexture: [{ name: 'img', x: 0, y: 0, width: 4, height: 4 }]
};
const clampedGlow = {
  code: 'MIGRATE_DRAGONBONES_TINT_CLAMPED',
  armature: 'hero',
  slot: 'glow',
  animation: 'hit',
  channel: 'b',
  multiplierPlusOffset: 2
};

test('a saturating slot tint is clamped and reported once per armature and slot', async t => {
  // Red multiplier 100 % with offset 128 passes full scale; mid tones of such a tint cannot match Egret 5.
  const tint = [1, 1, 1, 128 / 255, 0, 0];
  await withActor({ tint }, (_, active) => {
    const { light, dark } = active().sharedMaterial;
    assert.equal(light[0], 1);
    assert.equal(dark[0], Math.fround(decode(128 / 255)));
    assert.ok(codesFromClassic(active().sharedMaterial, tint, [0, 255]) <= EXACT);
  });
  const findings = [];
  const descriptor = convertDragonBones(saturatingSkeleton(), saturatingAtlas, {
    file: 'resource/hero_ske.json',
    findings
  });
  assert.deepEqual(convertDragonBones(saturatingSkeleton(), saturatingAtlas), descriptor);
  assert.equal(findings.length, 1);
  const [finding] = findings;
  assert.deepEqual(
    { ...finding, message: undefined },
    { ...clampedGlow, file: 'resource/hero_ske.json', message: undefined }
  );
  assert.match(finding.message, /clamp/);

  // The same skeleton in a classic project reaches inspect, gap-report and nothing else.
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'egret-migrate-tint-')));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const write = (relative, body) => {
    fs.mkdirSync(path.dirname(path.join(folder, relative)), { recursive: true });
    const bytes = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
    fs.writeFileSync(path.join(folder, relative), bytes);
  };
  write('egretProperties.json', {
    engineVersion: '5.2.29',
    compilerVersion: '5.2.29',
    modules: [{ name: 'egret' }, { name: 'game' }, { name: 'assetsmanager' }, { name: 'dragonBones' }]
  });
  write(
    'index.html',
    '<div data-content-width="360" class="egret-player" data-entry-class="Main" data-content-height="600" data-scale-mode="showAll"></div>'
  );
  write('manifest.json', { initial: ['libs/modules/egret/egret.js'], game: ['bin-debug/Main.js'] });
  write('src/Main.ts', 'class Main extends egret.Sprite {}\n');
  write('resource/default.res.json', {
    resources: [
      { name: 'hero_ske_json', type: 'json', url: 'hero_ske.json' },
      { name: 'hero_tex_json', type: 'json', url: 'hero_tex.json' },
      { name: 'hero_tex_png', type: 'image', url: 'hero_tex.png' }
    ],
    groups: [{ name: 'preload', keys: 'hero_ske_json,hero_tex_json,hero_tex_png' }]
  });
  write('resource/hero_ske.json', saturatingSkeleton());
  write('resource/hero_tex.json', saturatingAtlas);
  write('resource/hero_tex.png', PNG.sync.write({ width: 8, height: 4, data: Buffer.alloc(128) }));
  const inspected = inspectLegacyProject(folder, {
    bones: [{ skeleton: 'hero_ske_json', atlas: 'hero_tex_json', texture: 'hero_tex_png' }]
  });
  assert.deepEqual(
    inspected.findings.map(item => ({ ...item, message: undefined })),
    [{ ...clampedGlow, file: 'resource/hero_ske.json', message: undefined }]
  );
  assert.equal(JSON.stringify(inspected.bones).includes('MIGRATE_DRAGONBONES_TINT_CLAMPED'), false);
  const gap = runGapReport({ source: folder, autoBones: true });
  assert.deepEqual(
    gap.findings.map(item => ({ ...item, message: undefined })),
    [{ ...clampedGlow, file: 'resource/hero_ske.json', message: undefined }]
  );
});
