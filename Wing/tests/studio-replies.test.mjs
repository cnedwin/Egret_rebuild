// SPDX-License-Identifier: Apache-2.0
// What the creator is told of a game and of a change to it: what to do next first, sentences an AI wrote without their
// doubled stops, how much was decided for them, and what Wing did not take of the plan, by its kind.
import assert from 'node:assert/strict';
import test from 'node:test';
import { bibleWith } from '../server/memory-engine.mjs';
import {
  artLines,
  decidedLines,
  keptLines,
  planFacts,
  planLines,
  studioEditReply,
  trialLine
} from '../server/studio-replies.mjs';

const RECORD = {
  scale: '一片海湾',
  systems: [{ name: '拾贝' }, { name: '潮汐' }],
  milestones: [
    { title: '拾贝壳', done: true, trial: '拾起一枚时，看手感脆不脆。' },
    { title: '涨潮会赶人', done: true },
    { title: '图鉴', done: false, trial: '翻到第八页时，看有没有想集齐' }
  ]
};

test('a game says what its creator does next, and what was decided for them', () => {
  // The step just built says what to try; a game made in one go, the first step that says so.
  assert.equal(trialLine(RECORD, '拾贝壳'), '- **请你先试这一下**：拾起一枚时，看手感脆不脆');
  assert.equal(trialLine(RECORD, '涨潮会赶人'), '');
  assert.equal(trialLine(RECORD), '- **请你先试这一下**：拾起一枚时，看手感脆不脆');
  assert.equal(trialLine({ milestones: [{ title: '图鉴', done: false, trial: '翻一翻' }] }), '');
  assert.equal(trialLine(null), '');

  // How large the game is and what it is made of stand on their own: they go into its bible, the steps do not.
  assert.deepEqual(planFacts(RECORD), ['- **规模**：一片海湾', '- **系统**：拾贝、潮汐']);
  assert.deepEqual(planFacts(null), []);
  const lines = planLines(RECORD, { undo: true });
  assert.match(lines[0], /^- \*\*不满意这一步\*\*/);
  assert.equal(lines[1], '- **搭建步骤**：①拾贝壳 ✅  ②涨潮会赶人 ✅  ③图鉴 ⏭');
  assert.match(lines[2], /^- \*\*下一步\*\*：「图鉴」/);
  assert.equal(lines.length, 3);

  // Six are told, and how many more there are: a creator had been told of four and of none left out.
  const things = Array.from({ length: 8 }, (_, index) => ({
    what: `第 ${index + 1} 件。`,
    instead: `换法 ${index + 1}。`
  }));
  const [decided, later] = decidedLines({ decided: things, later: ['夜里的海滩。', '双人'] });
  assert.match(decided, /^- \*\*替你定的\*\*：第 1 件（也可以：换法 1）；第 2 件/);
  assert.match(decided, /第 6 件（也可以：换法 6）；还有 2 件在路线图里。想换哪样，说一句就行$/);
  assert.equal(later, '- **这次先没做的**：夜里的海滩、双人。想要哪样，说一句就加');
  assert.deepEqual(decidedLines({}), []);
});

test('the creator hears what a builder changed of the plan and what Wing did not take, each by its kind', () => {
  const [cards, changed] = [
    [
      { title: '图鉴', was: ['图鉴能翻满'], now: ['图鉴能翻满八页'] },
      { title: '夜滩', was: ['夜里也能玩。'], now: [] },
      { title: '收尾', was: [], now: ['有结局'] }
    ],
    keptLines({ cards: [], putBack: [] })
  ];
  assert.deepEqual(changed, []);
  assert.deepEqual(keptLines(undefined), []);
  assert.deepEqual(keptLines({ cards, putBack: ['broken', 'built'] }), [
    '- **后面的步骤**：照现在的游戏改了「图鉴」「夜滩」「收尾」的说明，路线图里能看。' +
      '「图鉴」怎样才算好，把“图鉴能翻满”改成了“图鉴能翻满八页”。「夜滩」怎样才算好，去掉了“夜里也能玩”'
  ]);
  // Conditions the plan had left out are told as those of the one who builds to them.
  assert.deepEqual(keptLines({ own: ['拾贝壳'] }), [
    '- **怎样才算好**：计划里没写「拾贝壳」的，是 AI 动手前自己定的，路线图里能看'
  ]);
  // A condition that was loosened is told as that, with both ways to read it, and not as steps put in another order.
  const refused = { title: '涨潮会赶人', was: ['撑过三次涨潮。'], now: ['撑过一次涨潮'] };
  assert.deepEqual(keptLines({ putBack: ['pass'], refused }), [
    '- **怎样才算好**：AI 想把「涨潮会赶人」的“撑过三次涨潮”改成“撑过一次涨潮”，Wing 没有收，仍按原来的查'
  ]);
  assert.match(
    keptLines({ putBack: ['pass'], refused: { ...refused, now: [] } })[0],
    /AI 想把「涨潮会赶人」的“撑过三次涨潮”去掉，Wing 没有收/
  );
  assert.match(keptLines({ putBack: ['pass'] })[0], /怎样才算好\*\*：AI 想改掉这一步的说法，Wing 没有收/);
  assert.deepEqual(keptLines({ putBack: ['steps', 'size'] }), [
    '- **计划**：AI 想改步骤的次序或数目，Wing 没有收。要增减步骤，在路线图里改',
    '- **计划**：AI 想改这款游戏的规模或时长，Wing 没有收'
  ]);
  // A long condition is cut short, with a mark of it.
  const long = { title: '图鉴', was: ['长'.repeat(200)], now: ['短'] };
  assert.match(keptLines({ cards: [long] })[0], /把“长{120}…”改成了“短”/);
});

test('an edit is told as what was done of it: no playtest is claimed, and nothing twice', () => {
  const edit = { engineUsed: '本机 Codex', changed: ['src/main.ts'], answers: ['涨潮会赶人'], playtests: [] };
  assert.match(studioEditReply(edit), /改了 1 个文件，检查之后放回游戏/);
  assert.match(studioEditReply({ ...edit, playtests: [{ skipped: 'no browser' }] }), /改了 1 个文件，检查之后放回游戏/);
  assert.match(studioEditReply({ ...edit, playtests: [{ fps: 60, changed: 0.2 }] }), /检查和试玩之后放回游戏/);
  // While steps are to come, what the last ones bring is not counted as missing.
  const readiness = {
    passed: 1,
    total: 3,
    items: [
      { id: 'phone', label: '手机上能玩能暂停', ok: true, foundation: true },
      { id: 'languages', label: '中英双语', ok: false, foundation: true },
      { id: 'credits', label: '制作人员表', ok: false }
    ]
  };
  assert.match(
    studioEditReply({ ...edit, readiness, complete: false }),
    /\*\*上线准备\*\*：现在还差中英双语，另外 1 项留给后面几步/
  );
  assert.match(
    studioEditReply({ ...edit, readiness, complete: true }),
    /\*\*上线准备\*\*：1\/3 项（还差：中英双语、制作人员表）/
  );
  // A step an earlier one had brought: the reply says so by its number, and this is only what the agent adds to it.
  assert.equal(studioEditReply({ ...edit, already: true, answers: ['前面已经做好。'] }), '');
  assert.equal(
    studioEditReply({ ...edit, already: true, answers: ['前面已经做好：图鉴在第 1 步就有了'] }),
    '图鉴在第 1 步就有了'
  );
  // The last one is checked as a whole game all the same, and the creator hears what that came to.
  assert.match(
    studioEditReply({
      ...edit,
      already: true,
      answers: ['前面已经做好。'],
      tests: { files: ['rules.test.ts'], passed: 3, failed: [] },
      readiness,
      complete: true
    }),
    /^- \*\*规则测试\*\*：3 个全部通过（1 个文件）\n- \*\*上线准备\*\*：1\/3 项/
  );
});

test('the creator hears where the pictures they gave went, and of one that was only to be gone by in the game', () => {
  const slots = [
    { id: 'hero', label: '主角', kind: 'sprite2d', url: '/games-live/bay/assets/asset-1.png' },
    { id: 'sea', label: '海面', kind: 'sprite2d', url: '/games-live/bay/assets/sea.jpg?v=2' }
  ];
  const none = { placed: [], missing: [], copied: [] };
  assert.deepEqual(artLines(undefined, slots), []);
  assert.deepEqual(artLines(none, slots), []);

  // Wing put them in itself, for a writer that could not: it says where, and what no slot took.
  const byWing = {
    ...none,
    placed: [{ name: 'asset-1', number: 1, into: slots[0] }],
    missing: [{ name: 'asset-2', number: 2 }],
    byWing: true
  };
  assert.deepEqual(artLines(byWing, slots), [
    '- **要放进游戏的图**：第 1 张放在「主角」里。放错了地方，在「美术与音效」里换',
    '- **要放进游戏的图**：第 2 张还没有用上。在「美术与音效」里挑一个位置，点「本地上传」放进去'
  ]);
  assert.match(
    artLines({ ...none, missing: [{ name: 'asset-1', number: 0 }], byWing: true }, [])[0],
    /：还没有用上：这款游戏的画面都由代码画出来/
  );

  // An agent in its own folder puts them in itself: what is there as it was given needs no word.
  const [lost, shipped, ...rest] = artLines(
    {
      placed: [{ name: 'asset-1', number: 1, art: 'assets/asset-1.png' }],
      missing: [{ name: 'asset-2', number: 2 }],
      copied: [
        // Wing keeps a large PNG as a JPEG: the slot is the same one.
        { name: 'reference-1', number: 0, art: 'assets/sea.png' },
        { name: 'style-2', number: 2, art: 'assets/spare/style.png' }
      ]
    },
    slots
  );
  assert.match(lost, /^- \*\*要放进游戏的图\*\*：第 2 张没有原样出现在游戏里，可能改过大小，也可能还没用上/);
  assert.match(
    shipped,
    /^- \*\*参考图进了游戏\*\*：你给的参考图原样用在「海面」里，第 2 张画风参考图原样用在游戏的图片里。请替换或移除副本，再保存版本或导出/
  );
  assert.deepEqual(rest, []);
});

test('a game made anew brings its bible the facts of how it is made, and leaves the creator’s own words', () => {
  const old = [
    '# 《拾贝》作品活体设定集',
    '',
    '- **原始灵感**：退潮时拾贝',
    '- **核心操作**：方向键',
    '- **规模**：三片海滩',
    '- **系统**：拾贝、潮汐',
    '- **生成引擎**：旧模型',
    '- **下一步**：「图鉴」',
    '',
    '- **小满**：主角的妹妹，怕螃蟹',
    ''
  ].join('\n');
  // The new one has no plan: the old one's size and systems are not true of it any more.
  assert.equal(
    bibleWith(old, ['- **核心操作**：点一下', '- **生成引擎**：新模型']),
    [
      '# 《拾贝》作品活体设定集',
      '',
      '- **原始灵感**：退潮时拾贝',
      '- **核心操作**：点一下',
      '- **生成引擎**：新模型',
      '',
      '- **小满**：主角的妹妹，怕螃蟹',
      ''
    ].join('\n')
  );
  assert.equal(
    bibleWith('# 我自己写的\n\n只有一句。\n', ['- **核心操作**：点一下']),
    '# 我自己写的\n\n只有一句。\n\n- **核心操作**：点一下\n'
  );
});

test('a completed step still discloses checks it could not perform', () => {
  const edit = {
    engineUsed: '模型 API',
    answers: ['前面已经做好'],
    already: true,
    changed: [],
    lazyNote: '还没测过的偷懒玩法',
    unchecked: 'model',
    playtests: [{ skipped: '浏览器不可用' }],
    kept: { putBack: ['agreement'] }
  };
  const reply = studioEditReply(edit);
  assert.match(reply, /还没测过的偷懒玩法/);
  assert.match(reply, /浏览器不可用/);
  assert.match(reply, /独立评审.*没有做/);
  assert.doesNotMatch(reply, /只过程序检查和自动试玩/);
  assert.match(reply, /系统检查/);
});
