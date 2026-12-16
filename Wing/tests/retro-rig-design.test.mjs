// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { proposeRigDesign } from '../server/retro-rig-design.mjs';

const request = { prompt: '一只西方的火龙' };
const design = {
  title: '火龙',
  width: 800,
  height: 600,
  parts: [
    {
      name: 'wing_2',
      parent: 'chest',
      pivot: [300, 300],
      paths: [{ d: 'M300,300 Q220 40 68 90 L100 140 160 150 Z', fill: '#eb7654', stroke: '#3E1834', lineWidth: 3 }]
    },
    {
      name: 'chest',
      parent: null,
      pivot: [330, 315],
      paths: [{ d: 'M252 288C328 228 404 246 404 304Q324.5 392 252 288Z', fill: '#d93b32' }]
    },
    {
      name: 'tail',
      parent: 'chest',
      pivot: [278, 302],
      paths: [{ d: 'M278 302L130 400Q220 336 272 290Z', fill: '#e05243' }]
    }
  ],
  clips: [
    {
      name: 'idle',
      duration: 2.4,
      loop: true,
      keys: [
        { at: 0.3, pose: { wing_2: { rotate: -12 }, chest: { y: 4, scaleX: -0.04, scaleY: 0.02 } } },
        { at: 0.6, pose: { tail: { x: 2, rotate: 7 } } }
      ]
    }
  ]
};

function model(result, calls = []) {
  return {
    loadRawConfig: () => ({ preferredBrain: 'openai' }),
    pickAvailableLlm: () => 'openai',
    async generateMultimodalText(options) {
      calls.push(options);
      return { text: typeof result === 'string' ? result : JSON.stringify(result) };
    }
  };
}

async function reject(change) {
  const bad = structuredClone(design);
  change(bad, bad.parts[0], bad.clips[0], bad.clips[0].keys[0]);
  await assert.rejects(proposeRigDesign(request, model(bad)), { status: 502, code: 'RIG_DESIGN_REPLY' });
}

test('only an explicit description reaches one selected model and paint order is independent of parent order', async () => {
  const calls = [];
  const reply = '\x60\x60\x60json\n' + JSON.stringify(design) + '\n\x60\x60\x60';
  assert.deepEqual(await proposeRigDesign(request, model(reply, calls)), design);
  assert.equal(calls.length, 1);
  assert.deepEqual(JSON.parse(calls[0].userPrompt), request);
  assert.deepEqual(calls[0].attachments, []);
  assert.equal(calls[0].strictProvider, true);
  assert.equal(calls[0].providerOverride, 'openai');
  assert.match(calls[0].systemPrompt, /Never default to a human/);
});

test('invalid requests never call a provider, unavailable AI never yields a fallback character', async () => {
  const calls = [];
  for (const input of [
    null,
    [],
    {},
    { prompt: '  ' },
    { prompt: 3 },
    { prompt: 'x'.repeat(1001) },
    { ...request, files: [] }
  ])
    await assert.rejects(proposeRigDesign(input, model(design, calls)), { status: 400 });
  assert.equal(calls.length, 0);
  await assert.rejects(proposeRigDesign(request, { loadRawConfig: () => ({ preferredBrain: 'builtin-synth' }) }), {
    status: 503,
    code: 'AI_UNAVAILABLE'
  });
  for (const reply of ['<svg/>', 'x'.repeat(96001), null, { ...design, url: 'file:///private' }])
    await assert.rejects(proposeRigDesign(request, model(reply)), { status: 502 });
  await assert.rejects(
    proposeRigDesign(request, {
      ...model(design),
      generateMultimodalText() {
        throw Error('secret');
      }
    }),
    error => error.code === 'RIG_DESIGN_FAILED' && error.status === 502 && !error.message.includes('secret')
  );
});

test('only one connected rooted rig with safe and unique identifiers is admitted', async () => {
  for (const name of [
    'root',
    'name',
    'pixels',
    'close',
    '__proto__',
    'prototype',
    'constructor',
    'Wing',
    '3tail',
    'a'.repeat(33),
    'tail',
    '../wing'
  ])
    await reject((_, part, clip, key) => {
      part.name = name;
      key.pose = { [name]: { rotate: 7 } };
    });
  for (const parent of [null, 'missing', 'wing_2', '__proto__'])
    await reject((_, part) => {
      part.parent = parent;
    });
  await reject(({ parts }) => {
    parts[0].parent = 'tail';
    parts[2].parent = 'wing_2';
  });
  await reject(({ parts }) => {
    parts[1].parent = 'tail';
  });
  for (const pivot of [
    [800, 1],
    [1, 600],
    [1, 601],
    [-0.5, 0],
    [0, -1],
    ['0', 1]
  ])
    await reject((_, part) => {
      part.pivot = pivot;
    });
  const inside = structuredClone(design);
  inside.parts[0].pivot = [799.9, 599.5];
  inside.parts[1].pivot = [0, 0];
  assert.deepEqual(await proposeRigDesign(request, model(inside)), inside);
  await reject(draft => {
    draft.width = 801;
  });
  await reject(draft => {
    draft.title = '<img>';
  });
  await reject(draft => {
    draft.parts = [draft.parts[1]];
  });
  await reject(draft => {
    draft.parts = Array(25).fill(draft.parts[0]);
  });
  const malicious = JSON.stringify(design).replace('"tail":{', '"__proto__":{"polluted":true},"tail":{');
  await assert.rejects(proposeRigDesign(request, model(malicious)), { status: 502 });
  assert.equal(Object.hasOwn(Object.prototype, 'polluted'), false);
});

test('invalid commands, dropped path suffixes, unbounded geometry and external paint are refused', async () => {
  for (const d of [
    '',
    'M1 2Z',
    'Z',
    'L1 2',
    'M1 2q3 4 5 6',
    'M0 2 A4 4 0 0 1 8 8',
    'M0 0 L1',
    'M0 0 Q4 3 5',
    'M0 0 C4 3 5 6 2',
    'M0 0 L1 2Z L3 4',
    'M0 0 L1 2 <script>',
    'M0 0 L801 2',
    'M0 0 L2 601',
    'M0 0 L-1 2',
    'M0 0L3,,4',
    'M0 0L3 4,',
    'M0 0L3 4Z,',
    'M0 0' + 'L1 1'.repeat(64)
  ])
    await reject((_, part) => {
      part.paths[0].d = d;
    });
  for (const patch of [{ fill: 'url(#x)' }, { fill: '#fff' }, { stroke: null }, { lineWidth: 17 }, { href: 'x' }])
    await reject((_, part) => Object.assign(part.paths[0], patch));
  await reject((_, part) => {
    part.paths = [];
  });
  await reject((_, part) => {
    part.paths = Array(33).fill(part.paths[0]);
  });
  await reject(({ parts }) => {
    for (const part of parts) part.paths = Array(32).fill({ d: 'M0 0' + 'L1 1'.repeat(24), fill: '#ffffff' });
  });
});

test('invalid pose channels, times and empty idle motion fail before preview', async () => {
  for (const patch of [{ name: 'walk' }, { loop: false }, { keys: [] }, { duration: 0 }, { preset: 'idle' }])
    await reject((_, part, clip) => Object.assign(clip, patch));
  for (const at of [-1, 0.6, 0.7, 2, '1'])
    await reject((_, part, clip, key) => {
      key.at = at;
    });
  for (const pose of [
    {},
    { missing: { rotate: 1 } },
    { chest: { x: 241 } },
    { chest: { scaleY: -1 } },
    { chest: { onclick: 0 } },
    { chest: { rotate: 181 } },
    { chest: { y: '4' } }
  ])
    await reject((_, part, clip, key) => {
      key.pose = pose;
    });
  await reject((_, part, clip) => {
    clip.keys = [{ at: 0.4, pose: { chest: { rotate: 0 } } }];
  });
  await reject(({ clips }) => clips.push(clips[0]));
});

test('reserve rest at both ends of every saved action without losing an authored boundary pose', async () => {
  const draft = structuredClone(design);
  draft.clips[0].keys.unshift({ at: 0, pose: {} });
  draft.clips[0].keys.push({ at: 1, pose: { chest: { scaleX: 0 } } });
  const keys = [
    { at: 0, pose: { tail: { rotate: -15 } } },
    { at: 0.25, pose: { tail: { rotate: 18 } } },
    { at: 1, pose: { wing_2: { y: 5 } } }
  ];
  draft.clips.push({ name: 'wave', loop: false, duration: 1, keys });
  draft.clips.push({ name: 'turn', loop: true, duration: 1, keys });
  draft.clips.push({ name: 'sway', loop: true, duration: 0.2, keys: [{ ...keys[2], at: 0.99999999 }] });
  const { clips } = await proposeRigDesign(request, model(draft));
  assert.deepEqual(clips[0], design.clips[0]);
  assert.deepEqual(clips[3].keys, [{ ...keys[2], at: 0.95 }]);
  for (const action of clips.slice(1, 3)) {
    assert.deepEqual(
      action.keys.map(k => k.at),
      [0.05, 0.275, 0.95]
    );
    assert.deepEqual(
      action.keys.map(k => k.pose),
      keys.map(k => k.pose)
    );
  }
});

test('disconnect cancels the in-flight proposal and a late response cannot be used', async () => {
  const cancel = new AbortController();
  const calls = [];
  const pending = proposeRigDesign(request, model(design, calls), cancel.signal);
  cancel.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(calls[0].signal.aborted, true);
  await assert.rejects(proposeRigDesign(request, model(design, calls), cancel.signal), { name: 'AbortError' });
  assert.equal(calls.length, 1);
});
