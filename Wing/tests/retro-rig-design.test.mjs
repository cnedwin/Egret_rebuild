// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { phoenixPlan } from '../server/rig-phoenix.mjs';
import { minimumBones, creature } from '../server/rig-subject.mjs';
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

test('studio expands a compact design to editable feathers and weighted tips with independently delayed curves', async () => {
  const calls = [];
  const prompt = '一只冰雪凤凰，绚丽，七彩羽翼，骨骼超过30个';
  const initial = phoenixPlan(prompt);
  initial.clips = initial.clips.slice(0, 1);
  const draft = await proposeRigDesign({ prompt, quality: 'studio' }, model(initial, calls));
  assert.equal(calls.length, 1);
  assert.deepEqual(JSON.parse(calls[0].userPrompt), { prompt });
  assert.match(calls[0].systemPrompt, /Required minimum: 31/);
  assert.doesNotMatch(calls[0].systemPrompt, /2000-3000|preferably 5-8/);
  assert.deepEqual(
    draft.clips.map(c => c.name),
    ['idle', 'move', 'attack', 'hit']
  );
  assert.equal(draft.parts.length, 43);
  assert.equal(draft.parts.filter(p => p.bend).length, 14);
  assert.equal(
    draft.parts.some(p => p.fan),
    false
  );
  const sample = draft.clips[0].keys.find(k => k.at === 0.32).pose;
  assert.notEqual(sample.wing_left_f0.rotate, sample.wing_left_f1.rotate);
  assert.notEqual(sample.wing_left_f0.rotate, sample.wing_left_f0_bend.rotate);
  for (const clip of draft.clips) assert.ok(clip.keys.some(k => k.pose.wing_left));
});

test('the studio refuses unsupported art, rigid placeholders and impossible counts before saving', async () => {
  const calls = [];
  await assert.rejects(proposeRigDesign({ prompt: '超过80根骨骼', quality: 'studio' }, model(design, calls)), {
    code: 'RIG_DESIGN_QUALITY'
  });
  assert.equal(calls.length, 0);
  assert.equal(minimumBones('冰雪凤凰，谷歌超过30个'), 31);
  assert.equal(minimumBones('at least 42 bones'), 42);
  assert.equal(minimumBones('最多20根骨骼'), 0);
  assert.equal(creature('龙骑士'), undefined);
  assert.equal(creature('一只火龙'), 'dragon');
  const input = { prompt: '冰雪凤凰', quality: 'studio' };
  await assert.rejects(proposeRigDesign(input, model(design)), { code: 'RIG_DESIGN_QUALITY' });
  await assert.rejects(proposeRigDesign({ ...input, prompt: '凤凰，至少60根骨骼' }, model(phoenixPlan())), {
    code: 'RIG_DESIGN_QUALITY'
  });
  for (const bad of [
    p => (p.fan.count = 17),
    p => (p.fan.colors = ['url(#asset)']),
    p => (p.fan.width = -2),
    p => (p.fan.tips[1] = [800, 0]),
    p => (p.paths[0].opacity = 0),
    p => (p.paths[0].gradient = [1, 1, 1, 1, '#ff0000']),
    p => (p.paths[0].gradient = [1, 1, 3, 1, 'red']),
    p => (p.bend = [10, 20, 10, 20])
  ]) {
    const art = phoenixPlan();
    bad(art.parts[0]);
    await assert.rejects(proposeRigDesign(input, model(art)), { code: 'RIG_DESIGN_REPLY' });
  }
});

const palette = ['#182041', '#29316F', '#3679be', '#8ae4ff', '#f9fbff', '#ffcf4b'];
const style = { title: 'Blue', palette, tempo: 0.92, stroke: 1.07 };
const directed = { prompt: '冰雪凤凰，超过 30 根骨骼', quality: 'directed' };
test('a compact direction controls feather geometry, materials and timing without accepting executable artwork', async () => {
  const calls = [];
  const art = { ...style, plumes: [...palette, '#f76372'], primaries: 14, train: 13, sweep: -1 };
  const plan = await proposeRigDesign(directed, model(art, calls));
  assert.equal(calls.length, 1);
  assert.deepEqual(JSON.parse(calls[0].userPrompt), { prompt: directed.prompt });
  assert.deepEqual(calls[0].attachments, []);
  assert.equal(plan.parts.length, 53);
  assert.equal(plan.clips.length, 7);
  assert.equal(plan.clips[0].duration, 3.4 / art.tempo);
  assert.equal(plan.parts.find(p => p.name === 'wing_left_f0').paths[0].fill, palette[0]);
  assert.ok(plan.parts.filter(p => p.bend).length > 10);
  const small = await proposeRigDesign(directed, model({ ...art, primaries: 11, train: 9, sweep: 1 }));
  assert.notDeepEqual(
    small.parts.find(p => p.name === 'tail_f2').paths,
    plan.parts.find(p => p.name === 'tail_f2').paths
  );
  for (const change of [
    { stroke: 500 },
    { tempo: 0 },
    { palette: palette.map(() => palette[0]) },
    { plumes: art.plumes.map(() => '<svg/>') },
    { train: 64 },
    { primaries: 7.5 },
    { sweep: -8 },
    { title: '<bad>' },
    { parts: [] }
  ]) {
    await assert.rejects(proposeRigDesign(directed, model({ ...art, ...change })), { code: 'RIG_DESIGN_REPLY' });
  }
  const dragon = await proposeRigDesign({ ...request, quality: 'directed' }, model(style));
  assert.deepEqual(dragon.dragonDirection, style);
  for (const prompt of ['一只水母', '火龙，超过14根骨骼', '一只凤凰，60根骨骼', '一个龙骑士']) {
    await assert.rejects(proposeRigDesign({ ...directed, prompt }, model(style, calls)), {
      code: 'RIG_DESIGN_QUALITY'
    });
  }
  assert.equal(calls.length, 1);
  assert.equal(minimumBones('不超过30根骨骼'), 0);
});

test('freehand artwork keeps authored joints even when a name resembles a generated plume', async () => {
  const art = phoenixPlan();
  const claw = art.parts.find(p => p.name === 'talon');
  claw.name = 'claw_f0';
  for (const { keys } of art.clips)
    for (const { pose } of keys) {
      pose.claw_f0 = pose.talon;
      delete pose.talon;
    }
  const draft = await proposeRigDesign({ ...directed, quality: 'studio' }, model(art));
  assert.deepEqual(draft.clips[0].keys.find(k => k.at === 0.17).pose.claw_f0, { rotate: -3.5 });
});

test('compact freehand palettes expand to bounded local gradients with no template substitution', async () => {
  const brief = { prompt: 'a translucent jellyfish', quality: 'studio' };
  const art = {
    title: 'Sea',
    palette,
    layers: ['bell', 'inner', 'mouth', 'frill'].map((name, i) => [
      name,
      i ? 'bell' : null,
      400,
      260,
      [
        [2, 'M200 260 Q400 10 600 260 Q400 300 200 260 Z', 0.82],
        [4, 'M210 258 Q400 214 590 258 Q400 220 210 258 Z'],
        [3, 'M260 175 Q320 135 430 143 Q340 152 260 175 Z']
      ]
    ]),
    clips: [{ name: 'idle', loop: true, duration: 2, keys: [{ at: 0.5, pose: { bell: { y: 12 } } }] }]
  };
  const calls = [];
  const result = await proposeRigDesign(brief, model(art, calls));
  assert.equal(calls.length, 1);
  assert.match(calls[0].systemPrompt, /zeroBasedPaletteIndex/);
  assert.deepEqual(result.parts[0].paths[0].gradient, [200, 10, 600, 300, palette[2], palette[0]]);
  assert.equal(result.parts[0].paths[0].opacity, 0.82);
  assert.equal(result.clips.length, 4);
  // A detailed bell may need more paint than the old 32-path limit.
  const detailed = structuredClone(art);
  const bell = detailed.layers[0][4];
  for (let i = 0; i < 33; i++)
    bell.push([4, 'M' + (220 + i * 8) + ' 212 L' + (225 + i * 8) + ' 217 L' + (220 + i * 8) + ' 221 Z']);
  const wire = JSON.stringify(detailed);
  const repaired = await proposeRigDesign(brief, model(wire.replace('],"clips":', ',"clips":')));
  assert.equal(repaired.parts[0].paths.length, 36);
  assert.deepEqual(repaired, await proposeRigDesign(brief, model(wire)));
  await assert.rejects(proposeRigDesign(brief, model(wire.slice(0, -2))), { code: 'RIG_DESIGN_REPLY' });
  await assert.rejects(proposeRigDesign(brief, model(wire.replace(']],"clips":', ',"clips":'))), {
    code: 'RIG_DESIGN_REPLY'
  });
  for (const patch of [
    [99, 'M10 10 L25 25 Z'],
    [2, 'M5 9 L910 55 Z'],
    [0, '<path/>'],
    [1, 'M10 10 L25 25 Z', 1.5]
  ]) {
    const bad = structuredClone(art);
    bad.layers[0][4][0] = patch;
    await assert.rejects(proposeRigDesign(brief, model(bad)), { code: 'RIG_DESIGN_REPLY' });
  }
});

function freehandActor() {
  return {
    title: 'Moonlight',
    palette,
    layers: ['body', 'eye_l', 'hand', 'streamer'].map((id, i) => [
      id,
      i ? 'body' : null,
      400,
      260,
      [
        [2, 'M200 260 Q400 10 600 260 Q400 300 200 260 Z'],
        [4, 'M210 258 Q400 214 590 258 L210 258 Z'],
        [3, 'M260 175 Q320 135 430 143 L260 175 Z']
      ]
    ]),
    clips: [
      { name: 'idle', duration: 2, loop: true, keys: [{ at: 0.5, pose: { eye_l: { scaleY: -0.88 } } }] },
      { name: 'attack', duration: 1, loop: false, keys: [{ at: 0.4, pose: { hand: { x: -241, y: 2 } } }] }
    ]
  };
}

test('freehand distinguishes authored movement, local repairs and joints to inspect in one request', async () => {
  const source = freehandActor();
  source.layers[0].splice(1, 1);
  const calls = [];
  const prompt = '戴面具的义士跑动中拔刀';
  const plan = await proposeRigDesign({ prompt, quality: 'studio' }, model(source, calls));
  assert.equal(calls.length, 1);
  assert.deepEqual(JSON.parse(calls[0].userPrompt), { prompt });
  assert.match(calls[0].systemPrompt, /dedicated move clip/);
  assert.match(calls[0].systemPrompt, /dedicated attack clip/);
  assert.doesNotMatch(calls[0].systemPrompt, /戴面具/);
  assert.equal(plan.parts[0].parent, null);
  assert.equal(plan.clips[0].keys[0].pose.eye_l.scaleY, -0.75);
  assert.equal(plan.clips[1].keys[0].pose.hand.x, -240);
  assert.deepEqual(plan.review.authored, ['idle', 'attack']);
  assert.deepEqual(plan.review.supplied, ['move', 'hit']);
  assert.equal(plan.review.adjustments.length, 3);
  assert.equal(plan.review.warnings.length, 1);
  assert.deepEqual(
    plan.review.spots.map(({ clip, at, part }) => [clip, at, part]),
    [['attack', 0.4, 'hand']]
  );
});

test('ambiguous parents, cycles and out-of-policy channels still stop freehand generation', async () => {
  for (const change of [
    x => x.layers[1].splice(1, 1),
    x => {
      x.layers[0].splice(1, 1);
      x.layers[2].splice(1, 1);
    },
    x => {
      x.layers[0].splice(1, 1);
      x.layers[2][1] = 'streamer';
      x.layers[3][1] = 'hand';
    },
    x => (x.clips[1].keys[0].pose.hand.x = -242),
    x => (x.clips[1].keys[0].pose.hand.x = '241'),
    x => (x.clips[0].keys[0].pose.eye_l.scaleY = -1.1),
    x => (x.clips[0].keys[0].pose.body = { scaleY: -0.88 })
  ]) {
    const source = freehandActor();
    change(source);
    await assert.rejects(proposeRigDesign({ prompt: 'a traveler', quality: 'studio' }, model(source)), {
      code: 'RIG_DESIGN_REPLY'
    });
  }
});

test('ground-strike guidance follows explicit action phrases and ignores negated requests', async () => {
  for (const [prompt, expected] of [
    ['六足机械蟹，双钳砸地', true],
    ['a clockwork giant slamming the ground', true],
    ['挥刀攻击，不要砸地', false],
    ['机械蟹，只要待机，不需要跑动和攻击', false]
  ]) {
    const calls = [];
    const plan = await proposeRigDesign({ prompt, quality: 'studio' }, model(freehandActor(), calls));
    assert.equal(plan.review.groundStrike, expected);
    assert.equal(calls[0].systemPrompt.includes('Ground strike:'), expected);
    assert.match(calls[0].systemPrompt, /counterclockwise/);
    if (prompt.includes('只要待机')) assert.doesNotMatch(calls[0].systemPrompt, /Include a dedicated/);
  }
});
